import 'package:flutter/services.dart' show PlatformException;
import 'package:local_auth/local_auth.dart';

/// Face ID, Touch ID or the device passcode. A device with none of them set up
/// has nothing to check, so it passes.
Future<bool> confirmDeviceOwner() async {
  final auth = LocalAuthentication();
  try {
    if (!await auth.isDeviceSupported()) return true;
    return await auth.authenticate(localizedReason: '驗證身分以顯示 API Key');
  } on LocalAuthException {
    return false;
  } on PlatformException {
    return false;
  }
}
