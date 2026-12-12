package com.classicarcade.retrocade

import android.os.Bundle
import android.view.KeyEvent
import android.view.MotionEvent
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(ClassicArcadeStoragePlugin::class.java)
        registerPlugin(ClassicArcadeGamepadPlugin::class.java)
        super.onCreate(savedInstanceState)
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        ClassicArcadeGamepadPlugin.activeInstance?.handleHardwareKeyEvent(event)
        return super.dispatchKeyEvent(event)
    }

    override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean {
        ClassicArcadeGamepadPlugin.activeInstance?.handleHardwareMotionEvent(event)
        return super.dispatchGenericMotionEvent(event)
    }
}
