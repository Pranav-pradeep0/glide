package com.glide.app.net

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class FallbackDnsTest {
    @Test fun keepsOnlyARecords() {
        val json = """{"Status":0,"Answer":[
            {"name":"a.example","type":5,"data":"b.example."},
            {"name":"b.example","type":1,"data":"1.2.3.4"},
            {"name":"b.example","type":1,"data":"5.6.7.8"}]}"""
        assertEquals(listOf("1.2.3.4", "5.6.7.8"), FallbackDns.parseAnswers("a.example", json).map { it.hostAddress })
    }

    @Test fun missingOrEmptyAnswerIsEmpty() {
        assertTrue(FallbackDns.parseAnswers("x", """{"Status":3}""").isEmpty())
        assertTrue(FallbackDns.parseAnswers("x", """{"Answer":[]}""").isEmpty())
    }
}
