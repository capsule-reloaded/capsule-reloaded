package com.github.capsulereloaded;

/** Input math kept separate so stick drift and trigger ranges can be tested on the JVM. */
final class InputMath {
    private InputMath() {}

    /**
     * Input devices a TV box makes for itself, never a player's gamepad: a Google TV Streamer's "virtual-search" and
     * "virtual-remote" (remote keys and one gamepad button: Android counts them as gamepads), uinput helpers, the
     * HDMI-CEC link to the television's remote, power and GPIO keys. Matched by name. (Their arrows and OK still
     * work as the TV remote's: MainActivity.)
     */
    private static final java.util.regex.Pattern SYSTEM_DEVICE = java.util.regex.Pattern.compile(
        "^(virtual[-_ ].*|virtual|uinput[-_].*)$|hdmi[-_ ]?cec|^cec[-_ ]|gpio[-_]keys|power ?button|sleep ?button|^qpnp|lid switch",
        java.util.regex.Pattern.CASE_INSENSITIVE);

    static boolean systemDevice(String name) {
        return name != null && SYSTEM_DEVICE.matcher(name.trim()).find();
    }

    static float clamp(float value, float min, float max) {
        return Math.max(min, Math.min(max, value));
    }

    static float centered(float value, float min, float max, float flat) {
        float scale = Math.max(Math.abs(min), Math.abs(max));
        if (scale <= 0) return 0;
        float normalized = clamp(value / scale, -1, 1);
        float deadzone = clamp(Math.max(0.12f, flat / scale), 0, 0.9f);
        if (Math.abs(normalized) <= deadzone) return 0;
        return Math.copySign((Math.abs(normalized) - deadzone) / (1 - deadzone), normalized);
    }

    static float trigger(float value, float min, float max, float flat) {
        if (max <= min) return 0;
        float normalized = clamp((value - min) / (max - min), 0, 1);
        float deadzone = clamp(Math.max(0.04f, flat / (max - min)), 0, 0.9f);
        return normalized <= deadzone ? 0 : (normalized - deadzone) / (1 - deadzone);
    }
}
