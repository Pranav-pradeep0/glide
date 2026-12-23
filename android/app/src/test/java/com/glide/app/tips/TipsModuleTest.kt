package com.glide.app.tips

import com.facebook.react.bridge.ReactMethod
import org.junit.Assert.assertEquals
import org.junit.Test

class TipsModuleTest {
    /** React Native throws the whole module away over one, and only when JS first asks for it. */
    @Test fun `no method for JS returns a value`() {
        val methods = TipsModule::class.java.declaredMethods.filter { it.isAnnotationPresent(ReactMethod::class.java) }
        assertEquals(setOf("state", "open", "buy", "thanked", "addListener", "removeListeners"), methods.map { it.name }.toSet())
        for (method in methods) assertEquals(method.name, Void.TYPE, method.returnType)
    }
}
