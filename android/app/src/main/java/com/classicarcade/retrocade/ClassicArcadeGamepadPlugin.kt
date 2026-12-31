package com.classicarcade.retrocade

import android.content.Context
import android.hardware.input.InputManager
import android.os.Build
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlin.math.abs

/**
 * Native Android controller discovery and KeyEvent/MotionEvent bridge.
 * Complements the WebView HTML5 Gamepad API for USB/Bluetooth gamepads on Android.
 */
@CapacitorPlugin(name = "ClassicArcadeGamepad")
class ClassicArcadeGamepadPlugin : Plugin(), InputManager.InputDeviceListener {

    private var inputManager: InputManager? = null

    companion object {
        @Volatile
        var activeInstance: ClassicArcadeGamepadPlugin? = null
    }

    override fun load() {
        super.load()
        activeInstance = this
        inputManager = context.getSystemService(Context.INPUT_SERVICE) as? InputManager
        inputManager?.registerInputDeviceListener(this, null)
    }

    override fun handleOnDestroy() {
        inputManager?.unregisterInputDeviceListener(this)
        if (activeInstance === this) {
            activeInstance = null
        }
        super.handleOnDestroy()
    }

    private fun isGamepadDevice(device: InputDevice): Boolean {
        val sources = device.sources
        val hasGamepad = (sources and InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD
        val hasJoystick = (sources and InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK
        return !device.isVirtual && (hasGamepad || hasJoystick)
    }

    private fun buildDeviceList(): JSArray {
        val arr = JSArray()
        for (id in InputDevice.getDeviceIds()) {
            val dev = InputDevice.getDevice(id) ?: continue
            if (!isGamepadDevice(dev)) continue
            arr.put(JSObject().apply {
                put("deviceId", dev.id)
                put("name", dev.name ?: "Android Controller")
                put("vendorId", dev.vendorId)
                put("productId", dev.productId)
                put(
                    "isExternal",
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) dev.isExternal else true
                )
            })
        }
        return arr
    }

    @PluginMethod
    fun listConnectedControllers(call: PluginCall) {
        call.resolve(JSObject().apply {
            put("controllers", buildDeviceList())
        })
    }

    override fun onInputDeviceAdded(deviceId: Int) {
        notifyListeners("controllersChanged", JSObject().apply {
            put("controllers", buildDeviceList())
        })
    }

    override fun onInputDeviceRemoved(deviceId: Int) {
        notifyListeners("controllersChanged", JSObject().apply {
            put("controllers", buildDeviceList())
        })
    }

    override fun onInputDeviceChanged(deviceId: Int) {
        notifyListeners("controllersChanged", JSObject().apply {
            put("controllers", buildDeviceList())
        })
    }

    fun handleHardwareKeyEvent(event: KeyEvent): Boolean {
        val dev = event.device ?: return false
        if (!isGamepadDevice(dev)) return false
        if (event.repeatCount > 0) return false

        val pressed = event.action == KeyEvent.ACTION_DOWN
        val released = event.action == KeyEvent.ACTION_UP
        if (!pressed && !released) return false

        val normalizedKeyCode = when (event.keyCode) {
            KeyEvent.KEYCODE_BUTTON_1 -> KeyEvent.KEYCODE_BUTTON_X
            KeyEvent.KEYCODE_BUTTON_2 -> KeyEvent.KEYCODE_BUTTON_A
            KeyEvent.KEYCODE_BUTTON_3 -> KeyEvent.KEYCODE_BUTTON_B
            KeyEvent.KEYCODE_BUTTON_4 -> KeyEvent.KEYCODE_BUTTON_Y
            KeyEvent.KEYCODE_BUTTON_5 -> KeyEvent.KEYCODE_BUTTON_L1
            KeyEvent.KEYCODE_BUTTON_6 -> KeyEvent.KEYCODE_BUTTON_R1
            KeyEvent.KEYCODE_BUTTON_7 -> KeyEvent.KEYCODE_BUTTON_L2
            KeyEvent.KEYCODE_BUTTON_8 -> KeyEvent.KEYCODE_BUTTON_R2
            KeyEvent.KEYCODE_BUTTON_9 -> KeyEvent.KEYCODE_BUTTON_SELECT
            KeyEvent.KEYCODE_BUTTON_10 -> KeyEvent.KEYCODE_BUTTON_START
            else -> event.keyCode
        }

        val isArcadeKey = normalizedKeyCode in setOf(
            KeyEvent.KEYCODE_DPAD_UP,
            KeyEvent.KEYCODE_DPAD_DOWN,
            KeyEvent.KEYCODE_DPAD_LEFT,
            KeyEvent.KEYCODE_DPAD_RIGHT,
            KeyEvent.KEYCODE_BUTTON_A,
            KeyEvent.KEYCODE_BUTTON_B,
            KeyEvent.KEYCODE_BUTTON_X,
            KeyEvent.KEYCODE_BUTTON_Y,
            KeyEvent.KEYCODE_BUTTON_L1,
            KeyEvent.KEYCODE_BUTTON_R1,
            KeyEvent.KEYCODE_BUTTON_L2,
            KeyEvent.KEYCODE_BUTTON_R2,
            KeyEvent.KEYCODE_BUTTON_START,
            KeyEvent.KEYCODE_BUTTON_SELECT
        )
        if (!isArcadeKey) return false

        notifyListeners("gamepadKeyEvent", JSObject().apply {
            put("deviceId", dev.id)
            put("deviceName", dev.name ?: "Android Controller")
            put("keyCode", normalizedKeyCode)
            put("pressed", pressed)
        })
        return false
    }

    fun handleHardwareMotionEvent(event: MotionEvent): Boolean {
        if ((event.source and InputDevice.SOURCE_JOYSTICK) != InputDevice.SOURCE_JOYSTICK ||
            event.action != MotionEvent.ACTION_MOVE
        ) {
            return false
        }
        val hatX = event.getAxisValue(MotionEvent.AXIS_HAT_X)
        val hatY = event.getAxisValue(MotionEvent.AXIS_HAT_Y)
        val stickX = event.getAxisValue(MotionEvent.AXIS_X)
        val stickY = event.getAxisValue(MotionEvent.AXIS_Y)

        val x = if (abs(hatX) > 0.35f) hatX else stickX
        val y = if (abs(hatY) > 0.35f) hatY else stickY

        notifyListeners("gamepadAxisEvent", JSObject().apply {
            put("deviceId", event.deviceId)
            put("x", x.toDouble())
            put("y", y.toDouble())
        })
        return false
    }
}
