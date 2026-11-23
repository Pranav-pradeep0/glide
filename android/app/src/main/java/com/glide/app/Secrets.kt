package com.glide.app

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.glide.app.player.BackgroundWork
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * AES-GCM under an AndroidKeyStore key: SMB passwords and addon links at rest.
 * Ciphertext is base64 of the 12-byte IV and the sealed bytes.
 */
object Secrets {
    // Named when only SMB used it. Renaming would orphan every password already saved.
    private const val ALIAS = "glide_smb"

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(ALIAS, null) as SecretKey?)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(
                KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build()
            )
        }.generateKey()
    }

    fun encrypt(plain: String): String {
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        return Base64.encodeToString(c.iv + c.doFinal(plain.toByteArray()), Base64.NO_WRAP)
    }

    /** Throws when the key is gone (app data restored onto another device): sign in again. */
    fun decrypt(sealed: String): String {
        val b = Base64.decode(sealed, Base64.NO_WRAP)
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply {
            init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, b, 0, 12))
        }
        return String(c.doFinal(b, 12, b.size - 12))
    }

    /** `GlideSecrets` for JS (addon links). Rejects when the text can't be opened on this device. */
    class Module(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
        override fun getName() = "GlideSecrets"

        @ReactMethod
        fun encrypt(plain: String, promise: Promise) = BackgroundWork.submit(promise) {
            promise.resolve(Secrets.encrypt(plain))
        }

        @ReactMethod
        fun decrypt(sealed: String, promise: Promise) = BackgroundWork.submit(promise) {
            promise.resolve(Secrets.decrypt(sealed))
        }
    }
}
