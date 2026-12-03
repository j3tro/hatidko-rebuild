<?php

if (! function_exists('now_ms')) {
    /** Current time in epoch milliseconds (the UI's native time unit). */
    function now_ms(): int
    {
        return (int) floor(microtime(true) * 1000);
    }
}
