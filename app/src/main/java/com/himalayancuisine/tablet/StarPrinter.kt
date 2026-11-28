package com.himalayancuisine.tablet

import android.graphics.Bitmap
import android.graphics.Color
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException

/**
 * Prints a picture on a Star TSP100III (TSP143IIILAN) over the network.
 * These printers have no built-in fonts: everything is sent as a black-and-white image using
 * Star Graphic Mode raster commands, on TCP port 9100. No Star app or driver is needed on the tablet.
 */
object StarPrinter {
    private const val ESC = 0x1B

    /** Turns a picture into Star raster commands. The printer feeds and cuts at the end of the page. */
    fun raster(bmp: Bitmap): ByteArray {
        val width = bmp.width - bmp.width % 8
        val bytesPerLine = width / 8
        val out = ByteArrayOutputStream(bytesPerLine * bmp.height + 64)
        out.write(byteArrayOf(ESC.toByte(), '*'.code.toByte(), 'r'.code.toByte(), 'R'.code.toByte()))   // reset raster settings
        out.write(byteArrayOf(ESC.toByte(), '*'.code.toByte(), 'r'.code.toByte(), 'A'.code.toByte()))   // enter raster mode
        out.write(byteArrayOf(ESC.toByte(), '*'.code.toByte(), 'r'.code.toByte(), 'P'.code.toByte(), '0'.code.toByte(), 0)) // continuous paper

        val row = IntArray(width)
        val line = ByteArray(bytesPerLine)
        for (y in 0 until bmp.height) {
            bmp.getPixels(row, 0, width, 0, y, width, 1)
            java.util.Arrays.fill(line, 0)
            for (x in 0 until width) {
                val c = row[x]
                val lum = (Color.red(c) * 299 + Color.green(c) * 587 + Color.blue(c) * 114) / 1000
                if (Color.alpha(c) > 127 && lum < 150) line[x shr 3] = (line[x shr 3].toInt() or (0x80 ushr (x and 7))).toByte()
            }
            out.write('b'.code)                       // one line of dots follows
            out.write(bytesPerLine and 0xFF)
            out.write(bytesPerLine shr 8)
            out.write(line)
        }
        out.write(byteArrayOf(ESC.toByte(), '*'.code.toByte(), 'r'.code.toByte(), 'B'.code.toByte()))   // leave raster mode: feed and cut
        return out.toByteArray()
    }

    enum class Result {
        /** The printer said it finished printing. */
        CONFIRMED,
        /** The printer sends no status, so there is nothing to check (the ticket was sent). */
        NO_STATUS,
        /** The ticket was sent and no fault was reported, but the printer never said it finished. */
        UNCONFIRMED,
    }

    /** Nothing was sent: the printer is not ready. */
    class NotReady(val reason: String) : Exception(reason)

    /** The ticket was sent, but may not have come out. */
    class Failed(val reason: String) : Exception(reason)

    // How long to wait for the printer, in milliseconds.
    var statusWaitMs = 1000L
    var confirmWaitMs = 30_000L
    var pollEveryMs = 3000L

    private val ASK_STATUS = byteArrayOf(ESC.toByte(), 0x06, 0x01)   // "send your status now"
    private const val ETB = 0x17                                      // "count up when you have printed to here"

    /** Collects what the printer sends back on the connection. */
    private class Reader(private val socket: Socket) {
        private val input = socket.getInputStream()
        private var buf = ByteArray(0)
        var closed = false

        /** Waits up to [ms] for more bytes, then returns the newest status received since the last clear(). */
        fun read(ms: Long): StarStatus? {
            if (closed) return StarStatus.latest(buf)
            val chunk = ByteArray(512)
            try {
                socket.soTimeout = ms.toInt().coerceAtLeast(1)
                val n = input.read(chunk)
                if (n < 0) closed = true
                else buf = (buf + chunk.copyOf(n)).let { if (it.size > 4096) it.copyOfRange(it.size - 2048, it.size) else it }
            } catch (_: SocketTimeoutException) {
            }
            return StarStatus.latest(buf)
        }

        /** Waits up to [ms] for a status; null if none comes. */
        fun await(ms: Long): StarStatus? {
            val end = System.currentTimeMillis() + ms
            while (true) {
                read(end - System.currentTimeMillis())?.let { return it }
                if (closed || System.currentTimeMillis() >= end) return null
            }
        }

        fun clear() { buf = ByteArray(0) }
    }

    /** The status on a new connection: some printers send it unasked, others when asked. */
    private fun currentStatus(r: Reader, o: OutputStream): StarStatus? {
        r.await(statusWaitMs)?.let { return it }
        if (r.closed) return null
        o.write(ASK_STATUS); o.flush()
        r.await(statusWaitMs)?.let { return it }
        if (r.closed) return null
        o.write(ETB); o.flush()   // older firmware: an ETB mark also makes it send its status
        var latest = r.await(statusWaitMs * 2) ?: return null
        // Let any late answer to the question above arrive, so the counter used is the newest.
        val end = System.currentTimeMillis() + statusWaitMs
        while (!r.closed && System.currentTimeMillis() < end) latest = r.read(end - System.currentTimeMillis()) ?: latest
        return latest
    }

    /**
     * Sends one ticket (any number of copies) and waits until the printer says it has printed it.
     * Throws if the printer cannot be reached, is not ready (NotReady) or fails while printing (Failed).
     * With [requireStatus] (this printer has answered before), silence counts as not ready.
     */
    @Synchronized
    fun print(ip: String, port: Int, bmp: Bitmap, copies: Int = 1, requireStatus: Boolean = false): Result {
        require(ip.isNotBlank()) { "No printer address set" }
        val data = raster(bmp)
        Socket().use { s ->
            s.connect(InetSocketAddress(ip, port), 5000)
            val o = s.getOutputStream()
            val r = Reader(s)

            // 1. Is it ready? If not, send nothing, so it cannot print twice later.
            val before = currentStatus(r, o)
            if (before == null && r.closed) throw NotReady("the printer closed the connection")
            if (before == null && requireStatus) throw NotReady("the printer did not answer the status check")
            before?.notReady?.let { throw NotReady(it) }
            r.clear()

            // 2. Send the ticket. A write has no time limit of its own, so close the connection if it hangs:
            // otherwise a stuck printer would also stop new-order alerts.
            val guard = Thread { try { Thread.sleep(confirmWaitMs); s.close() } catch (_: Exception) {} }
            guard.isDaemon = true
            guard.start()
            try {
                repeat(copies.coerceIn(1, 5)) { o.write(data) }
                if (before?.counter != null) o.write(ETB)
                o.flush()
            } catch (e: IOException) {
                throw Failed("the connection to the printer was lost")
            } finally {
                guard.interrupt()
            }
            if (before?.counter == null) {
                Thread.sleep(300) // let the last bytes leave before closing
                return Result.NO_STATUS
            }

            // 3. Wait until the printer's counter moves: only then has the ticket come out.
            val end = System.currentTimeMillis() + confirmWaitMs
            var nextPoll = System.currentTimeMillis() + pollEveryMs
            var last: StarStatus? = null
            try {
                while (System.currentTimeMillis() < end && !r.closed) {
                    val now = r.read(minOf(nextPoll, end) - System.currentTimeMillis())
                    if (now != null) {
                        last = now
                        now.fault?.let { throw Failed(it) }
                        if (now.counter != null && now.counter != before.counter) return Result.CONFIRMED
                    }
                    if (System.currentTimeMillis() >= nextPoll) {
                        o.write(ASK_STATUS); o.flush()
                        nextPoll = System.currentTimeMillis() + pollEveryMs
                    }
                }
            } catch (e: IOException) {
                throw Failed("the connection to the printer was lost")
            }
            if (r.closed) throw Failed("the connection to the printer was lost")
            if (last?.offline == true) throw Failed("the printer went offline")
            return Result.UNCONFIRMED
        }
    }

    /** True if something answers on the printer's port. */
    fun reachable(ip: String, port: Int): Boolean = try {
        Socket().use { it.connect(InetSocketAddress(ip, port), 3000) }; true
    } catch (e: Exception) { false }
}
