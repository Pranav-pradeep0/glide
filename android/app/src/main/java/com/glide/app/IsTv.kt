package com.glide.app

import android.content.Context
import android.content.res.Configuration

/** Whether this is an Android TV. */
val Context.isTv: Boolean
    get() = (resources.configuration.uiMode and Configuration.UI_MODE_TYPE_MASK) == Configuration.UI_MODE_TYPE_TELEVISION
