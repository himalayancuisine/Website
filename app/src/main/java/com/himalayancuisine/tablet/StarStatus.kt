package com.himalayancuisine.tablet

/**
 * The status a Star printer sends back (Star "automatic status"), from the Star Graphic Mode
 * command specifications. Byte 1 says how many bytes the status has; the counter goes up by one
 * each time the printer reaches an ETB mark, which it only does after printing has finished.
 */
data class StarStatus(
    val coverOpen: Boolean,
    val offline: Boolean,
    val paperOut: Boolean,
    val cutterError: Boolean,
    val overheated: Boolean,
    val fatalError: Boolean,
    val counter: Int?,
) {
    /** What staff need to fix, or null. "Offline" on its own is not included: see notReady. */
    val fault: String?
        get() = when {
            coverOpen -> "the printer cover is open"
            paperOut -> "the printer is out of paper"
            cutterError -> "the paper cutter is jammed"
            overheated -> "the printer is too hot"
            fatalError -> "the printer reports an error (switch it off and on)"
            else -> null
        }

    /** Why a ticket must not be sent now, or null if the printer is ready. */
    val notReady: String? get() = fault ?: if (offline) "the printer is offline" else null

    companion object {
        /** The newest complete status in the bytes received so far, or null. */
        fun latest(data: ByteArray, length: Int = data.size): StarStatus? {
            var found: StarStatus? = null
            var i = 0
            while (i < length) {
                val h = data[i].toInt() and 0xFF
                val n = ((h shr 1) and 0x07) or ((h shr 2) and 0x18)
                // A first byte has bit 0 set and bit 4 clear. Anything else (such as network padding) is skipped.
                if (h and 0x11 != 0x01 || n !in 7..15) { i++; continue }
                if (i + n > length) break
                fun b(k: Int) = data[i + k].toInt() and 0xFF
                found = StarStatus(
                    coverOpen = b(2) and 0x20 != 0,
                    offline = b(2) and 0x08 != 0,
                    paperOut = b(5) and 0x08 != 0,
                    cutterError = b(3) and 0x08 != 0,
                    overheated = b(3) and 0x40 != 0,
                    fatalError = b(3) and 0x20 != 0,
                    counter = if (n >= 8) ((b(7) shr 1) and 0x07) or ((b(7) shr 2) and 0x18) else null,
                )
                i += n
            }
            return found
        }
    }
}
