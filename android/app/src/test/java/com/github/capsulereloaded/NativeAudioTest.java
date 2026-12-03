package com.github.capsulereloaded;

import android.content.res.AssetFileDescriptor;

import org.junit.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

public class NativeAudioTest {
    /** A SoundPool stand-in that writes down what it is asked. */
    static final class FakePool implements NativeAudio.Pool {
        final List<String> calls = new ArrayList<>();
        int nextStream = 1;
        boolean full;
        @Override public int load(AssetFileDescriptor fd) { return 0; }
        @Override public int play(int sample, float gain, int loop, float rate) {
            if (full) return 0;
            calls.add("play " + sample + " " + gain + " " + loop + " " + rate);
            return nextStream++;
        }
        @Override public void stop(int stream) { calls.add("stop " + stream); }
        @Override public void setVolume(int stream, float gain) { calls.add("volume " + stream + " " + gain); }
        @Override public void setRate(int stream, float rate) { calls.add("rate " + stream + " " + rate); }
        @Override public void setLoop(int stream, int loop) { calls.add("loop " + stream + " " + loop); }
        @Override public void autoPause() { calls.add("autoPause"); }
        @Override public void release() { calls.add("release"); }
    }

    private static FakePool[] pools() {
        FakePool[] p = new FakePool[NativeAudio.POOLS];
        for (int i = 0; i < p.length; i++) p[i] = new FakePool();
        return p;
    }

    @Test public void mapsEveryFormOfTheGameUrlToTheAssetPath() {
        assertEquals("data/audio/1000.ogg", NativeAudio.assetPath("./data/audio/1000.ogg"));
        assertEquals("data/audio/1000.ogg", NativeAudio.assetPath("data/audio/1000.ogg"));
        assertEquals("data/audio/1000.ogg", NativeAudio.assetPath("/assets/data/audio/1000.ogg?v=ab12"));
        assertEquals("data/audio/1000.ogg", NativeAudio.assetPath("https://appassets.androidplatform.net/assets/data/audio/1000.ogg?v=ab12"));
    }

    @Test public void refusesPathsOutsideTheGame() {
        assertEquals("", NativeAudio.assetPath("../secrets.txt"));
        assertEquals("", NativeAudio.assetPath("./data/../../x.ogg"));
        assertEquals("", NativeAudio.assetPath(null));
    }

    @Test public void handlesKeepThePoolAndTheStream() {
        for (int pool = 0; pool < NativeAudio.POOLS; pool++) {
            for (int stream : new int[] {1, 2, 7, 1000, 123456789}) {
                int h = NativeAudio.handle(pool, stream);
                assertTrue(h > 0);
                assertEquals(pool, NativeAudio.poolOf(h));
                assertEquals(stream, NativeAudio.streamOf(h));
            }
        }
    }

    @Test public void gainsAndRatesAsSoundPoolTakesThem() {
        assertEquals(0f, NativeAudio.gain(Double.NaN), 0);
        assertEquals(0f, NativeAudio.gain(-1), 0);
        assertEquals(1f, NativeAudio.gain(3), 0);
        assertEquals(0.1f, NativeAudio.gain(Math.pow(10, -2000 / 2000.0)), 0);
        assertTrue(NativeAudio.rateAllowed(0.5));
        assertTrue(NativeAudio.rateAllowed(2.0));
        assertFalse(NativeAudio.rateAllowed(2.0001));
        assertFalse(NativeAudio.rateAllowed(0.4999));
        assertFalse(NativeAudio.rateAllowed(Double.NaN));
        assertEquals(-1, NativeAudio.loopCount(true));
        assertEquals(0, NativeAudio.loopCount(false));
    }

    @Test public void aLoadedSoundPlaysAsAStreamThePageControls() {
        FakePool[] p = pools();
        NativeAudio audio = new NativeAudio(p);
        audio.loaded("native-sounds/tick.wav", 2, 5);
        int h = audio.playStream("native-sounds/tick.wav", 0.5, 1.5, true);
        assertEquals(2, NativeAudio.poolOf(h));
        audio.setStreamVolume(h, 0.25);
        assertTrue(audio.setStreamRate(h, 2.0));
        assertFalse(audio.setStreamRate(h, 2.5));
        audio.setStreamLoop(h, false);
        audio.stopStream(h);
        int s = NativeAudio.streamOf(h);
        assertEquals(List.of("play 5 0.5 -1 1.5", "volume " + s + " 0.25", "rate " + s + " 2.0", "loop " + s + " 0", "stop " + s), p[2].calls);
        String info = audio.diagnostics();
        assertTrue(info, info.contains("\"plays\":1,\"streams\":1,\"fallbacks\":0"));
    }

    @Test public void notLoadedOrOutOfRangeIsLeftToThePage() {
        FakePool[] p = pools();
        NativeAudio audio = new NativeAudio(p);
        assertEquals(0, audio.playStream("native-sounds/blop.wav", 1, 1, false));
        audio.loaded("native-sounds/blop.wav", 0, 1);
        assertEquals(0, audio.playStream("native-sounds/blop.wav", 1, 2.01, false));
        assertEquals(0, audio.playStream("native-sounds/blop.wav", 1, 0.49, false));
        p[0].full = true;
        assertEquals(0, audio.playStream("native-sounds/blop.wav", 1, 1, false));
        assertTrue(p[0].calls.isEmpty());
        String info = audio.diagnostics();
        assertTrue(info, info.contains("\"plays\":0,\"streams\":0,\"fallbacks\":2"));
    }

    @Test public void theWindowsFocusStopsOneShotsNotThePagesVoices() {
        FakePool[] p = pools();
        NativeAudio audio = new NativeAudio(p);
        audio.loaded("a.wav", 1, 1);
        audio.setActive(true);
        assertTrue(audio.play("a.wav", 1));
        int h = audio.playStream("a.wav", 1, 1, true);
        assertTrue(h != 0);
        audio.setActive(false);
        // the one-shot (stream 1) stops, the page's looping voice (stream 2) does not
        assertEquals(List.of("play 1 1.0 0 1.0", "play 1 1.0 -1 1.0", "stop 1"), p[1].calls);
        // without focus play() is silent, the page's voices still start
        assertTrue(audio.play("a.wav", 1));
        assertTrue(audio.playStream("a.wav", 1, 1, false) != 0);
        audio.stopAll();
        for (FakePool pool : p) assertTrue(pool.calls.contains("autoPause"));
    }

    @Test public void countsTheSoundsThePagePlaysItself() {
        NativeAudio audio = new NativeAudio(pools());
        audio.noteWebSound("music");
        audio.noteWebSound("music");
        audio.noteWebSound("offset");
        audio.noteWebSound("\"},{");
        String info = audio.diagnostics();
        assertTrue(info, info.contains("\"web\":{\"music\":2,\"offset\":1,\"other\":1}"));
    }

    @Test public void nothingAfterRelease() {
        FakePool[] p = pools();
        NativeAudio audio = new NativeAudio(p);
        audio.loaded("a.wav", 0, 1);
        int h = audio.playStream("a.wav", 1, 1, false);
        audio.release();
        audio.stopStream(h);
        assertEquals(0, audio.playStream("a.wav", 1, 1, false));
        assertEquals(List.of("play 1 1.0 0 1.0", "release"), p[0].calls);
    }
}
