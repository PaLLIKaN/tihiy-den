package ru.tihiyden.diary

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import org.bouncycastle.crypto.hpke.HPKE
import org.json.JSONObject
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.SecureRandom
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

internal fun ByteArray.b64() = Base64.getUrlEncoder().withoutPadding().encodeToString(this)
internal fun String.unb64() = Base64.getUrlDecoder().decode(this)
internal fun ByteArray.hex() = joinToString("") { (it.toInt() and 255).toString(16).padStart(2, '0') }
internal fun String.hash() = MessageDigest.getInstance("SHA-256").digest(toByteArray()).hex()
private val rng = SecureRandom()
internal fun syncId() = ByteArray(16).also(rng::nextBytes).hex()
private fun context(label: String) = ("tihiy-den/v2/" + label).toByteArray()

internal class SyncKeys(private val alias: String = "td.sync.v2") {
    private val store get() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    private val signing get() = alias + ".sign"
    private val wrapping get() = alias + ".box"

    fun clear() { store.apply { deleteEntry(signing); deleteEntry(wrapping) } }

    fun create(origin: String): JSONObject {
        val signingKey = KeyPairGenerator.getInstance("EC", "AndroidKeyStore").run {
            initialize(KeyGenParameterSpec.Builder(signing, KeyProperties.PURPOSE_SIGN)
                .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                .setDigests(KeyProperties.DIGEST_SHA256).build())
            generateKeyPair()
        }
        KeyGenerator.getInstance("AES", "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(wrapping, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setKeySize(256)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
        val suite = hpke()
        val recipient = suite.generatePrivateKey()
        return JSONObject().put("origin", origin).put("signing", signingKey.public.encoded.b64())
            .put("pub", suite.serializePublicKey(recipient.public).b64())
            .put("private", suite.serializePrivateKey(recipient.private).b64())
    }

    fun sign(message: String): String = Signature.getInstance("SHA256withECDSA").run {
        initSign(store.getKey(signing, null) as PrivateKey)
        update(message.toByteArray())
        sign().b64()
    }

    private fun local() = SyncCipher(store.getKey(wrapping, null) as SecretKey)
    fun protect(profile: JSONObject) = local().encrypt("android/state", profile.toString())
    fun restore(box: String) = JSONObject(local().decrypt("android/state", box))
}

private fun hpke() = HPKE(HPKE.mode_base, HPKE.kem_P256_SHA256, HPKE.kdf_HKDF_SHA256, HPKE.aead_AES_GCM256)

// RFC 9180 base mode, the same empty info and per-device AAD as the web vault.
internal fun openEnvelope(profile: JSONObject, prefix: String, envelope: String): ByteArray {
    val suite = hpke()
    val pair = suite.deserializePrivateKey(profile.getString("private").unb64(), profile.getString("pub").unb64())
    val bytes = envelope.unb64()
    require(bytes.size == 113)
    val opener = suite.setupBaseR(bytes.copyOfRange(0, 65), pair, byteArrayOf())
    return opener.open(context(prefix + profile.getString("id")), bytes.copyOfRange(65, bytes.size))
        .also { require(it.size == 32) }
}

internal class SyncCipher(private val key: SecretKey) {
    constructor(root: ByteArray) : this(SecretKeySpec(root, "AES"))
    fun encrypt(label: String, json: String): String = Cipher.getInstance("AES/GCM/NoPadding").run {
        init(Cipher.ENCRYPT_MODE, key)
        updateAAD(context(label))
        require(iv.size == 12)
        (iv + doFinal(json.toByteArray())).b64()
    }
    fun decrypt(label: String, box: String): String = Cipher.getInstance("AES/GCM/NoPadding").run {
        val data = box.unb64()
        require(data.size >= 28)
        init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, data, 0, 12))
        updateAAD(context(label))
        String(doFinal(data, 12, data.size - 12), Charsets.UTF_8)
    }
}
