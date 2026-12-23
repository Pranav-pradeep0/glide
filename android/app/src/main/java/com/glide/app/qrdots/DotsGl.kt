package com.glide.app.qrdots

import android.content.res.AssetManager
import android.graphics.SurfaceTexture
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLDisplay
import android.opengl.EGLSurface
import android.opengl.GLES20
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Random

/** EGL, the shader and the points for one surface. Every call is on the render thread. */
internal class DotsGl(private val assets: AssetManager) {
    private var display: EGLDisplay = EGL14.EGL_NO_DISPLAY
    private var context: EGLContext = EGL14.EGL_NO_CONTEXT
    private var surface: EGLSurface = EGL14.EGL_NO_SURFACE
    private var program = 0
    private var buffer = 0
    private var loaded: String? = null
    private val uniforms = HashMap<String, Int>()

    fun open(texture: SurfaceTexture) {
        display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
        val version = IntArray(2)
        check(EGL14.eglInitialize(display, version, 0, version, 1)) { "eglInitialize" }
        val configs = arrayOfNulls<EGLConfig>(1)
        val found = IntArray(1)
        val wanted = intArrayOf(
            EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT,
            EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_ALPHA_SIZE, 8,
            EGL14.EGL_NONE,
        )
        check(EGL14.eglChooseConfig(display, wanted, 0, configs, 0, 1, found, 0) && found[0] > 0) { "no EGL config" }
        val es2 = intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE)
        context = EGL14.eglCreateContext(display, configs[0], EGL14.EGL_NO_CONTEXT, es2, 0)
        check(context != EGL14.EGL_NO_CONTEXT) { "eglCreateContext" }
        surface = EGL14.eglCreateWindowSurface(display, configs[0], texture, intArrayOf(EGL14.EGL_NONE), 0)
        check(surface != EGL14.EGL_NO_SURFACE) { "eglCreateWindowSurface" }
        check(EGL14.eglMakeCurrent(display, surface, surface, context)) { "eglMakeCurrent" }

        program = GLES20.glCreateProgram()
        for ((type, source) in listOf(GLES20.GL_VERTEX_SHADER to Shaders.VERTEX, GLES20.GL_FRAGMENT_SHADER to Shaders.FRAGMENT)) {
            val shader = GLES20.glCreateShader(type)
            GLES20.glShaderSource(shader, source)
            GLES20.glCompileShader(shader)
            GLES20.glAttachShader(program, shader)
            GLES20.glDeleteShader(shader) // goes with the program
        }
        ATTRIBUTES.forEachIndexed { i, name -> GLES20.glBindAttribLocation(program, i, name) }
        GLES20.glLinkProgram(program)
        val linked = IntArray(1)
        GLES20.glGetProgramiv(program, GLES20.GL_LINK_STATUS, linked, 0)
        check(linked[0] == GLES20.GL_TRUE) { "link: ${GLES20.glGetProgramInfoLog(program)}" }
        GLES20.glUseProgram(program)
        GLES20.glEnable(GLES20.GL_BLEND)
        GLES20.glBlendFunc(GLES20.GL_ONE, GLES20.GL_ONE_MINUS_SRC_ALPHA)
        GLES20.glClearColor(0f, 0f, 0f, 0f)
    }

    /** The points of the phone, the plane and [subject], in the dark theme's tones or the light one's. */
    fun load(subject: String, light: Boolean) {
        val key = "$subject$light"
        if (key == loaded) return
        val file = assets.open(ASSET).use { it.readBytes() }
        val shape = DotsMath.COUNT * POINT
        check(file.size == 2 * DotsMath.SHAPES * shape) { "$ASSET is ${file.size} bytes" }
        val theme = (if (light) DotsMath.SHAPES else 0) * shape
        val starts = intArrayOf(theme, theme + shape, theme + (2 + DotsMath.SUBJECTS.indexOf(subject).coerceAtLeast(0)) * shape)

        val points = ByteBuffer.allocateDirect(DotsMath.COUNT * STRIDE).order(ByteOrder.nativeOrder())
        val source = ByteBuffer.wrap(file).order(ByteOrder.LITTLE_ENDIAN)
        val random = Random(7)
        for (i in 0 until DotsMath.COUNT) {
            for (start in starts) for (v in 0 until 4) points.putShort(source.getShort(start + i * POINT + v * 2))
            repeat(4) { points.put(random.nextInt(256).toByte()) }
        }
        points.position(0)

        if (buffer == 0) buffer = IntArray(1).also { GLES20.glGenBuffers(1, it, 0) }[0]
        GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, buffer)
        GLES20.glBufferData(GLES20.GL_ARRAY_BUFFER, DotsMath.COUNT * STRIDE, points, GLES20.GL_STATIC_DRAW)
        for (i in 0..2) {
            GLES20.glEnableVertexAttribArray(i)
            GLES20.glVertexAttribPointer(i, 4, GLES20.GL_SHORT, false, STRIDE, i * POINT)
        }
        GLES20.glEnableVertexAttribArray(3)
        GLES20.glVertexAttribPointer(3, 4, GLES20.GL_UNSIGNED_BYTE, true, STRIDE, 3 * POINT)
        loaded = key
    }

    private fun at(name: String) = uniforms.getOrPut(name) { GLES20.glGetUniformLocation(program, name) }

    fun set(name: String, x: Float) = GLES20.glUniform1f(at(name), x)

    fun set(name: String, x: Float, y: Float) = GLES20.glUniform2f(at(name), x, y)

    fun set(name: String, x: Float, y: Float, z: Float) = GLES20.glUniform3f(at(name), x, y, z)

    /** False once the surface takes no more frames. */
    fun draw(width: Int, height: Int): Boolean {
        GLES20.glViewport(0, 0, width, height)
        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT)
        GLES20.glDrawArrays(GLES20.GL_POINTS, 0, DotsMath.COUNT)
        return EGL14.eglSwapBuffers(display, surface)
    }

    /** Safe after a failed [open] too. The display is the process's own, so it is not terminated. */
    fun close() {
        if (display == EGL14.EGL_NO_DISPLAY) return
        // The buffer and the program go with their context.
        EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT)
        if (surface != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(display, surface)
        if (context != EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(display, context)
        EGL14.eglReleaseThread()
        display = EGL14.EGL_NO_DISPLAY
    }

    private companion object {
        const val ASSET = "qr_dots.bin"
        const val POINT = 8 // x, y, z, light as int16
        const val STRIDE = 3 * POINT + 4 // three shapes and four random bytes
        val ATTRIBUTES = arrayOf("phone", "plane", "subject", "rnd")
    }
}
