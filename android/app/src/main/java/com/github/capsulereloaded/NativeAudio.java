package com.github.capsulereloaded;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.content.res.AssetManager;
import android.media.AudioAttributes;
import android.media.SoundPool;
import android.os.SystemClock;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;

import java.io.IOException;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * The game's effects through Android's SoundPool. The WebView's audio output adds a noticeable delay on TVs;
 * preloaded native samples start at once. Two ways to use it:
 * <ul>
 * <li>{@link #play}: a sound played once, fire and forget (Boom Buds' way, kept as it was);</li>
 * <li>{@link #playStream} and the calls that take its stream: a voice the page keeps control of (volume, rate,
 * looping, stop), as Capsule Reloaded's sound model needs (src/platform/androidSound.ts).</li>
 * </ul>
 * Either returns "not played" when the sound is not loaded (yet, or never): the page then plays it itself with
 * Web Audio, as it does for the music. Nothing is ever queued. Files are the packaged game's own, stored
 * uncompressed in the APK (noCompress in app/build.gradle): 16-bit PCM .wav here (made by
 * tools/build/pcm-sounds.ts), Ogg Vorbis in Boom Buds.
 */
final class NativeAudio {
    /** SoundPool decodes its sounds one at a time: several pools decode in parallel */
    static final int POOLS = 4;
    /** playback rates SoundPool plays as asked (it clamps anything else to this range) */
    static final double MIN_RATE = 0.5;
    static final double MAX_RATE = 2.0;
    /**
     * Sounds decoded at once while the menus show: one, so that the menus keep their frame rate (four decoders
     * took every core of a TV for seconds after the first press); every pool once a match is coming (hurry).
     */
    private static final int CALM_DECODES = 1;
    /** a decode that has not reported back by then no longer holds the next one */
    private static final long DECODE_WAIT_MS = 3000;
    private static final int STREAMS_PER_POOL = 16;
    /** one-shot sounds remembered, to stop them when the app loses the screen */
    private static final int ONE_SHOTS_KEPT = 64;
    /** the page's voices remembered, to stop them all (stopAll); the page stops each when its sound model does */
    private static final int PAGE_STREAMS_KEPT = 256;

    /** What this class needs of a SoundPool (an interface, so that the JVM tests can stand in for it). */
    interface Pool {
        int load(AssetFileDescriptor fd);
        /** a stream id, 0 when refused */
        int play(int sample, float gain, int loop, float rate);
        void stop(int stream);
        void setVolume(int stream, float gain);
        void setRate(int stream, float rate);
        void setLoop(int stream, int loop);
        void autoPause();
        void autoResume();
        void release();
    }

    private static final class SoundPoolAdapter implements Pool {
        final SoundPool pool;
        SoundPoolAdapter(SoundPool pool) { this.pool = pool; }
        @Override public int load(AssetFileDescriptor fd) { return pool.load(fd, 1); }
        @Override public int play(int sample, float gain, int loop, float rate) { return pool.play(sample, gain, gain, 1, loop, rate); }
        @Override public void stop(int stream) { pool.stop(stream); }
        @Override public void setVolume(int stream, float gain) { pool.setVolume(stream, gain, gain); }
        @Override public void setRate(int stream, float rate) { pool.setRate(stream, rate); }
        @Override public void setLoop(int stream, int loop) { pool.setLoop(stream, loop); }
        @Override public void autoPause() { pool.autoPause(); }
        @Override public void autoResume() { pool.autoResume(); }
        @Override public void release() { pool.release(); }
    }

    private final AssetManager assets;
    private final ExecutorService loader = Executors.newSingleThreadExecutor();
    private final Pool[] pools = new Pool[POOLS];

    private static final class Sample {
        final int pool;
        final int id;
        boolean loaded;
        Sample(int pool, int id) { this.pool = pool; this.id = id; }
    }

    /** asset path -> sample, while loading or loaded */
    private final Map<String, Sample> samples = new HashMap<>();
    /** (pool, SoundPool id) -> sample */
    private final Map<Long, Sample> byId = new HashMap<>();
    /** (pool, SoundPool id) -> load status, for sounds decoded before they were registered */
    private final Map<Long, Integer> early = new HashMap<>();
    private final Set<String> failed = new HashSet<>();
    /** streams of play(), newest last */
    private final ArrayDeque<Integer> oneShots = new ArrayDeque<>();
    /** streams of playStream() the page has not stopped, oldest first */
    private final LinkedHashSet<Integer> pageStreams = new LinkedHashSet<>();
    /** the app is paused: the page's voices are paused with it (pause / resume) */
    private boolean paused;
    /** sounds the page played with Web Audio although the app is there, by reason (noteWebSound) */
    private final Map<String, Integer> webSounds = new TreeMap<>();
    private int next;
    private int decodeLimit = CALM_DECODES;
    /** decodes under way, and when the last one started */
    private int decoding;
    private long decodeStartedAt;
    private int loadedCount;
    private boolean active;
    private boolean released;
    private int plays;
    private int streams;
    private int fallbacks;
    private long firstRequestAt;
    private long lastLoadedAt;
    private String lastError = "";

    NativeAudio(Context context) {
        assets = context.getAssets();
        AudioAttributes attributes = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_GAME)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
        try {
            for (int i = 0; i < POOLS; i++) {
                final int pool = i;
                SoundPool soundPool = new SoundPool.Builder().setMaxStreams(STREAMS_PER_POOL).setAudioAttributes(attributes).build();
                soundPool.setOnLoadCompleteListener((source, id, status) -> loadComplete(pool, id, status));
                pools[i] = new SoundPoolAdapter(soundPool);
            }
        } catch (RuntimeException failure) {
            lastError = failure.getClass().getSimpleName();
            for (int i = 0; i < POOLS; i++) if (pools[i] != null) { pools[i].release(); pools[i] = null; }
        }
    }

    /** For the JVM tests: these pools, no assets (sounds are made loaded with {@link #loaded}). */
    NativeAudio(Pool[] given) {
        assets = null;
        System.arraycopy(given, 0, pools, 0, POOLS);
    }

    private static long key(int pool, int id) { return ((long) pool << 32) | (id & 0xffffffffL); }

    /** The page's handle of a stream: SoundPool's stream ids are counted per pool, so the pool goes with it. */
    static int handle(int pool, int stream) { return stream * POOLS + pool; }
    static int poolOf(int handle) { return handle % POOLS; }
    static int streamOf(int handle) { return handle / POOLS; }

    /** SoundPool's loop count: -1 forever, 0 once. */
    static int loopCount(boolean loop) { return loop ? -1 : 0; }

    static boolean rateAllowed(double rate) { return rate >= MIN_RATE && rate <= MAX_RATE; }

    /** A gain for SoundPool (0 to 1); not a number is silence. */
    static float gain(double volume) {
        if (!(volume > 0)) return 0f;
        return (float) Math.min(1, volume);
    }

    private synchronized void loadComplete(int pool, int id, int status) {
        if (released) return;
        decodeDone();
        Sample sample = byId.get(key(pool, id));
        if (sample == null) {
            // (decoded before load() registered it: it does when it gets the lock)
            early.put(key(pool, id), status);
            return;
        }
        finish(sample, status);
    }

    private void decodeDone() {
        if (decoding > 0) decoding--;
        notifyAll();
    }

    /** A match is coming: the sounds still missing decode in every pool at once. */
    synchronized void hurry() {
        decodeLimit = POOLS;
        notifyAll();
    }

    private void finish(Sample sample, int status) {
        if (status == 0) {
            sample.loaded = true;
            loadedCount++;
            lastLoadedAt = SystemClock.uptimeMillis();
        } else {
            lastError = "decoder status " + status;
            for (Map.Entry<String, Sample> e : samples.entrySet()) if (e.getValue() == sample) failed.add(e.getKey());
        }
    }

    /** For the JVM tests: `path` is loaded as sound `id` of `pool`. */
    synchronized void loaded(String path, int pool, int id) {
        Sample sample = new Sample(pool, id);
        sample.loaded = true;
        samples.put(assetPath(path), sample);
        byId.put(key(pool, id), sample);
        loadedCount++;
    }

    /** "https://appassets.androidplatform.net/assets/data/audio/1000.ogg?v=...", "/assets/data/audio/1000.ogg",
     * "./data/audio/1000.ogg" or "data/audio/1000.ogg" -> the asset's path in the APK. */
    static String assetPath(String path) {
        if (path == null) return "";
        int q = path.indexOf('?');
        String p = q >= 0 ? path.substring(0, q) : path;
        int scheme = p.indexOf("://");
        if (scheme >= 0) {
            int slash = p.indexOf('/', scheme + 3);
            p = slash >= 0 ? p.substring(slash) : "";
        }
        if (p.startsWith("./")) p = p.substring(2);
        if (p.startsWith("/")) p = p.substring(1);
        if (p.startsWith("assets/")) p = p.substring("assets/".length());
        return p.contains("..") ? "" : p;
    }

    /** Load these sounds ahead of time, in this order (a JSON array of paths). */
    void preload(String json) {
        try {
            JSONArray list = new JSONArray(json);
            synchronized (this) { if (firstRequestAt == 0) firstRequestAt = SystemClock.uptimeMillis(); }
            for (int i = 0; i < list.length(); i++) {
                String path = assetPath(list.getString(i));
                loader.execute(() -> load(path));
            }
        } catch (JSONException e) {
            lastError = "preload list";
        }
    }

    private void load(String path) {
        int pool;
        Pool soundPool;
        synchronized (this) {
            if (released || pools[0] == null || assets == null || path.isEmpty() || samples.containsKey(path) || failed.contains(path)) return;
            // (only this loader thread waits here; play() takes the lock meanwhile)
            while (decoding >= decodeLimit && SystemClock.uptimeMillis() - decodeStartedAt < DECODE_WAIT_MS) {
                try { wait(250); } catch (InterruptedException e) { return; }
                if (released) return;
            }
            decoding++;
            decodeStartedAt = SystemClock.uptimeMillis();
            pool = next++ % POOLS;
            soundPool = pools[pool];
        }
        try (AssetFileDescriptor fd = assets.openFd(path)) {
            // (outside the lock: an older SoundPool's load() waits while its decoder is busy, and play() must not)
            int id = soundPool.load(fd);
            synchronized (this) {
                if (released) return;
                if (id == 0) { decodeDone(); failed.add(path); return; }
                Sample sample = new Sample(pool, id);
                samples.put(path, sample);
                byId.put(key(pool, id), sample);
                Integer status = early.remove(key(pool, id));
                if (status != null) finish(sample, status);
            }
        } catch (IOException | RuntimeException e) {
            synchronized (this) {
                decodeDone();
                failed.add(path);
                lastError = path + ": " + e.getClass().getSimpleName();
            }
            Log.w("CapsuleNativeAudio", "Cannot load " + path + ": " + e);
        }
    }

    /** The loaded sample of this path, or null (and its loading asked for, unless it failed before). */
    private Sample ready(String rawPath) {
        String path = assetPath(rawPath);
        Sample sample = samples.get(path);
        if (sample != null && sample.loaded) return sample;
        if (sample == null && !failed.contains(path) && assets != null) loader.execute(() -> load(path));
        return null;
    }

    /** True when the sound was played (or deliberately silent); false asks the page to play it itself. */
    synchronized boolean play(String rawPath, double volume) {
        if (released || pools[0] == null) return false;
        Sample sample = ready(rawPath);
        if (sample == null) {
            fallbacks++;
            return false;
        }
        if (!active || !Double.isFinite(volume) || volume <= 0) return true;
        float gain = (float) Math.min(1, volume);
        int stream = pools[sample.pool].play(sample.id, gain, 0, 1);
        if (stream != 0) {
            plays++;
            oneShots.addLast(handle(sample.pool, stream));
            while (oneShots.size() > ONE_SHOTS_KEPT) oneShots.removeFirst();
        }
        return true;
    }

    /**
     * Start a voice that the page keeps control of: `volume` a gain (0 to 1), `rate` the playback rate (1 = the
     * file's own sample rate; 0.5 to 2), looping forever or played once. Returns its handle for the calls
     * below, or 0 when it was not started (not loaded, a rate SoundPool would change, no stream free): the page
     * then plays it itself. Unlike play(), it does not depend on the window's focus: the page decides when its
     * voices sound (it silences them when it is hidden), as it does with Web Audio.
     */
    synchronized int playStream(String rawPath, double volume, double rate, boolean loop) {
        if (released || pools[0] == null || !rateAllowed(rate)) return 0;
        Sample sample = ready(rawPath);
        if (sample == null) {
            fallbacks++;
            return 0;
        }
        int stream = pools[sample.pool].play(sample.id, gain(volume), loopCount(loop), (float) rate);
        if (stream == 0) {
            fallbacks++;
            lastError = "no stream free";
            return 0;
        }
        plays++;
        streams++;
        int h = handle(sample.pool, stream);
        pageStreams.add(h);
        if (pageStreams.size() > PAGE_STREAMS_KEPT) {
            Iterator<Integer> oldest = pageStreams.iterator();
            oldest.next();
            oldest.remove();
        }
        return h;
    }

    private Pool poolOfHandle(int handle) {
        if (released || handle <= 0) return null;
        return pools[poolOf(handle)];
    }

    synchronized void stopStream(int handle) {
        pageStreams.remove(handle);
        Pool pool = poolOfHandle(handle);
        if (pool != null) pool.stop(streamOf(handle));
    }

    synchronized void setStreamVolume(int handle, double volume) {
        Pool pool = poolOfHandle(handle);
        if (pool != null) pool.setVolume(streamOf(handle), gain(volume));
    }

    /** False (and nothing changed) for a rate outside 0.5 to 2: the page then hands the voice to Web Audio. */
    synchronized boolean setStreamRate(int handle, double rate) {
        if (!rateAllowed(rate)) return false;
        Pool pool = poolOfHandle(handle);
        if (pool != null) pool.setRate(streamOf(handle), (float) rate);
        return true;
    }

    synchronized void setStreamLoop(int handle, boolean loop) {
        Pool pool = poolOfHandle(handle);
        if (pool != null) pool.setLoop(streamOf(handle), loopCount(loop));
    }

    /** The page played a sound with Web Audio for this reason (music, offset, rate...): counted for getAudioInfo. */
    synchronized void noteWebSound(String reason) {
        String r = reason == null ? "" : reason.replaceAll("[^A-Za-z]", "");
        if (r.isEmpty() || r.length() > 24) r = "other";
        if (!webSounds.containsKey(r) && webSounds.size() >= 8) r = "other";
        Integer n = webSounds.get(r);
        webSounds.put(r, n == null ? 1 : n + 1);
    }

    /**
     * The window has the screen (or not). Without it the one-shot sounds of play() stop and play() is silent;
     * the page's voices (playStream) are the page's business, as its Web Audio is: they keep going.
     */
    synchronized void setActive(boolean value) {
        active = value && !released;
        if (!active) stopOneShots();
    }

    private void stopOneShots() {
        for (int h : oneShots) {
            Pool pool = poolOfHandle(h);
            if (pool != null) pool.stop(streamOf(h));
        }
        oneShots.clear();
    }

    /**
     * The app is paused (another app or the TV's home screen has it): the one-shots stop and the page's voices
     * pause where they are. The page hears of it too (it is hidden, src/platform/shell.ts) and then stops its
     * voices itself, which it starts again when it is shown; if it is not hidden, {@link #resume} lets them go on,
     * so that a looping voice the page thinks is playing (the speed-up tick) is heard again.
     */
    synchronized void pause() {
        setActive(false);
        if (paused || released) return;
        paused = true;
        for (Pool pool : pools) if (pool != null) pool.autoPause();
    }

    /** The app has the screen again: what {@link #pause} paused plays on (what the page stopped meanwhile does not). */
    synchronized void resume() {
        if (!paused || released) return;
        paused = false;
        for (Pool pool : pools) if (pool != null) pool.autoResume();
    }

    /** Every sound stops (the page reloads, or the page asks): stopped, so that no resume() brings one back. */
    synchronized void stopAll() {
        stopOneShots();
        for (int h : pageStreams) {
            Pool pool = poolOfHandle(h);
            if (pool != null) pool.stop(streamOf(h));
        }
        pageStreams.clear();
    }

    synchronized String diagnostics() {
        long loadMs = lastLoadedAt > 0 ? lastLoadedAt - firstRequestAt : -1;
        StringBuilder web = new StringBuilder("{");
        for (Map.Entry<String, Integer> e : webSounds.entrySet()) {
            if (web.length() > 1) web.append(',');
            web.append('"').append(e.getKey()).append("\":").append(e.getValue());
        }
        web.append('}');
        return "{\"backend\":\"Android SoundPool\",\"pools\":" + POOLS + ",\"decoders\":" + decodeLimit + ",\"active\":" + active + ",\"loaded\":" + loadedCount
            + ",\"requested\":" + samples.size() + ",\"failed\":" + failed.size() + ",\"plays\":" + plays
            + ",\"streams\":" + streams + ",\"fallbacks\":" + fallbacks + ",\"web\":" + web + ",\"loadMs\":" + loadMs
            + ",\"lastError\":\"" + lastError.replace("\"", "'") + "\"}";
    }

    synchronized void release() {
        if (released) return;
        released = true;
        active = false;
        loader.shutdownNow();
        for (int i = 0; i < POOLS; i++) if (pools[i] != null) { pools[i].release(); pools[i] = null; }
        samples.clear();
        byId.clear();
        early.clear();
        oneShots.clear();
        pageStreams.clear();
    }
}
