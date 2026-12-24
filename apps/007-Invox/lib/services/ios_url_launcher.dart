import 'package:flutter/services.dart';

import '../domain/ports.dart';

/// iOS native [ExternalUrlLauncher] backed by `UIApplication.shared.open`
/// over the `com.invox.oauth/methods` MethodChannel.
class IosUrlLauncher implements ExternalUrlLauncher {
  const IosUrlLauncher({
    this.channel = const MethodChannel('com.invox.oauth/methods'),
  });

  final MethodChannel channel;

  @override
  Future<bool> launchExternalUrl(Uri uri) async {
    try {
      final opened = await channel.invokeMethod<bool>('openExternalUrl', {
        'url': uri.toString(),
      });
      return opened ?? false;
    } catch (_) {
      return false;
    }
  }
}
