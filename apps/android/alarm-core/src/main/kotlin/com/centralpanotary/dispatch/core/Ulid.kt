package com.centralpanotary.dispatch.core

import java.security.SecureRandom

fun interface IdSource {
    fun next(): String
}

object Ulids : IdSource {
    private const val ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
    private val random = SecureRandom()

    override fun next(): String {
        val entropy = ByteArray(10)
        random.nextBytes(entropy)
        return generate(System.currentTimeMillis(), entropy)
    }

    fun generate(timeMillis: Long, entropy: ByteArray): String {
        require(entropy.size == 10) { "ULID entropy is 10 bytes" }
        val chars = CharArray(26)
        var time = timeMillis and 0xFFFFFFFFFFFFL
        for (i in 9 downTo 0) {
            chars[i] = ALPHABET[(time and 31L).toInt()]
            time = time ushr 5
        }
        var acc = 0
        var bits = 0
        var pos = 10
        for (byte in entropy) {
            acc = (acc shl 8) or (byte.toInt() and 0xFF)
            bits += 8
            while (bits >= 5) {
                bits -= 5
                chars[pos++] = ALPHABET[(acc ushr bits) and 31]
            }
        }
        return String(chars)
    }
}
