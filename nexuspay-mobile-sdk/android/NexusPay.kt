package com.nexuspay.sdk

import android.app.Activity
import android.content.Intent
import android.net.Uri

/** Launch only. The merchant server must confirm capture via the gateway. */
object NexusPay {
    fun openCheckout(activity: Activity, checkoutUrl: String): Result<Unit> = runCatching {
        val uri = Uri.parse(checkoutUrl)
        require(uri.scheme == "https" && uri.encodedAuthority == "checkout.stripe.com")
        activity.startActivity(Intent(Intent.ACTION_VIEW, uri))
    }
}
