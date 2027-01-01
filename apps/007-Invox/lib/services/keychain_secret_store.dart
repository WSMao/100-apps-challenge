import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../domain/ports.dart';

/// [SecretStore] backed by the system keychain (Windows: DPAPI). Items stay on
/// this device and do not sync to iCloud.
class KeychainSecretStore implements SecretStore {
  const KeychainSecretStore();

  static const _storage = FlutterSecureStorage(
    iOptions: IOSOptions(
      accessibility: KeychainAccessibility.first_unlock_this_device,
    ),
    mOptions: MacOsOptions(
      accessibility: KeychainAccessibility.first_unlock_this_device,
    ),
  );

  @override
  Future<String?> read(String key) => _storage.read(key: key);

  @override
  Future<void> write(String key, String? value) =>
      value == null || value.isEmpty
      ? _storage.delete(key: key)
      : _storage.write(key: key, value: value);
}
