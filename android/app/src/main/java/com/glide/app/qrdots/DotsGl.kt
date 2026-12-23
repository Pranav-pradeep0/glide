package com.glide.app.qrdots

import android.graphics.SurfaceTexture
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLDisplay
import android.opengl.EGLSurface
import android.opengl.GLES20
import java.nio.Buffer

/** EGL, a shader (one program for each set of defines) and buffers for one surface. Every call is on the render thread. */
internal class DotsGl(
    private val vertex: String,
    private val fragment: String,
    private val attributes: Array<String>,
) : Uniforms {
    private var display: EGLDisplay = EGL14.EGL_NO_DISPLAY
    private var context: EGLContext = EGL14.EGL_NO_CONTEXT
    private var surface: EGLSurface = EGL14.EGL_NO_SURFACE
    private class Program(val id: Int) {
        val uniforms = HashMap<String, Int>()
    }

    private val programs = HashMap<String, Program>()
    private lateinit var program: Program

    /** [samples] of anti-aliasing for triangles' edges, where the device has them; 0 for none. */
    fun open(texture: SurfaceTexture, samples: Int = 0) {
        display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
        val version = IntArray(2)
        check(EGL14.eglInitialize(display, version, 0, version, 1)) { "eglInitialize" }
        val config = (if (samples > 0) config(samples) else null) ?: checkNotNull(config(0)) { "no EGL config" }
        val es2 = intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE)
        context = EGL14.eglCreateContext(display, config, EGL14.EGL_NO_CONTEXT, es2, 0)
        check(context != EGL14.EGL_NO_CONTEXT) { "eglCreateContext" }
        surface = EGL14.eglCreateWindowSurface(display, config, texture, intArrayOf(EGL14.EGL_NONE), 0)
        check(surface != EGL14.EGL_NO_SURFACE) { "eglCreateWindowSurface" }
        check(EGL14.eglMakeCurrent(display, surface, surface, context)) { "eglMakeCurrent" }

        GLES20.glEnable(GLES20.GL_BLEND)
        GLES20.glBlendFunc(GLES20.GL_ONE, GLES20.GL_ONE_MINUS_SRC_ALPHA)
        GLES20.glClearColor(0f, 0f, 0f, 0f)
    }

    /** Selects the program with [defines] put before both shaders, made the first time it is asked for. */
    fun use(defines: String = "") {
        program = programs.getOrPut(defines) { build(defines) }
        GLES20.glUseProgram(program.id)
    }

    private fun build(defines: String): Program {
        val id = GLES20.glCreateProgram()
        for ((type, source) in listOf(GLES20.GL_VERTEX_SHADER to vertex, GLES20.GL_FRAGMENT_SHADER to fragment)) {
            val shader = GLES20.glCreateShader(type)
            GLES20.glShaderSource(shader, defines + source)
            GLES20.glCompileShader(shader)
            val compiled = IntArray(1)
            GLES20.glGetShaderiv(shader, GLES20.GL_COMPILE_STATUS, compiled, 0)
            check(compiled[0] == GLES20.GL_TRUE) { "compile: ${GLES20.glGetShaderInfoLog(shader)}" }
            GLES20.glAttachShader(id, shader)
            GLES20.glDeleteShader(shader) // goes with the program
        }
        attributes.forEachIndexed { i, name -> GLES20.glBindAttribLocation(id, i, name) }
        GLES20.glLinkProgram(id)
        val linked = IntArray(1)
        GLES20.glGetProgramiv(id, GLES20.GL_LINK_STATUS, linked, 0)
        check(linked[0] == GLES20.GL_TRUE) { "link: ${GLES20.glGetProgramInfoLog(id)}" }
        return Program(id)
    }

    private fun config(samples: Int): EGLConfig? {
        val configs = arrayOfNulls<EGLConfig>(1)
        val found = IntArray(1)
        val wanted = intArrayOf(
            EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT,
            EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_ALPHA_SIZE, 8,
            EGL14.EGL_SAMPLE_BUFFERS, if (samples > 0) 1 else 0, EGL14.EGL_SAMPLES, samples,
            EGL14.EGL_NONE,
        )
        val ok = EGL14.eglChooseConfig(display, wanted, 0, configs, 0, 1, found, 0) && found[0] > 0
        return if (ok) configs[0] else null
    }

    /** Puts [data] in a buffer ([old], or a new one) and binds it; [attribute] then says what is where in it. */
    fun buffer(data: Buffer, bytes: Int, old: Int = 0): Int {
        val id = if (old != 0) old else IntArray(1).also { GLES20.glGenBuffers(1, it, 0) }[0]
        bind(id)
        GLES20.glBufferData(GLES20.GL_ARRAY_BUFFER, bytes, data, if (old != 0) GLES20.GL_DYNAMIC_DRAW else GLES20.GL_STATIC_DRAW)
        return id
    }

    fun bind(buffer: Int) = GLES20.glBindBuffer(GLES20.GL_ARRAY_BUFFER, buffer)

    fun attribute(index: Int, type: Int, normalized: Boolean, stride: Int, offset: Int) {
        GLES20.glEnableVertexAttribArray(index)
        GLES20.glVertexAttribPointer(index, 4, type, normalized, stride, offset)
    }

    fun noAttribute(index: Int) = GLES20.glDisableVertexAttribArray(index)

    /** -1, which GL ignores, for one this program does not use. */
    private fun at(name: String) = program.uniforms.getOrPut(name) { GLES20.glGetUniformLocation(program.id, name) }

    override fun set(name: String, x: Float) = GLES20.glUniform1f(at(name), x)

    override fun set(name: String, x: Float, y: Float) = GLES20.glUniform2f(at(name), x, y)

    override fun set(name: String, x: Float, y: Float, z: Float) = GLES20.glUniform3f(at(name), x, y, z)

    override fun set(name: String, x: Float, y: Float, z: Float, w: Float) = GLES20.glUniform4f(at(name), x, y, z, w)

    fun clear(width: Int, height: Int) {
        GLES20.glViewport(0, 0, width, height)
        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT)
    }

    fun draw(mode: Int, first: Int, count: Int) = GLES20.glDrawArrays(mode, first, count)

    /** False once the surface takes no more frames. */
    fun swap(): Boolean = EGL14.eglSwapBuffers(display, surface)

    /** Safe after a failed [open] too. The display is the process's own, so it is not terminated. */
    fun close() {
        if (display == EGL14.EGL_NO_DISPLAY) return
        // The buffers and the programs go with their context.
        EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT)
        if (surface != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(display, surface)
        if (context != EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(display, context)
        EGL14.eglReleaseThread()
        display = EGL14.EGL_NO_DISPLAY
        surface = EGL14.EGL_NO_SURFACE
        context = EGL14.EGL_NO_CONTEXT
        programs.clear()
    }
}
