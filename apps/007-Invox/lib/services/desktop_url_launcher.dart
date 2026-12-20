import 'dart:io';

import '../domain/ports.dart';

/// Launches external URLs on desktop platforms using the native OS shell command.
class DesktopUrlLauncher implements ExternalUrlLauncher {
  const DesktopUrlLauncher();

  @override
  Future<bool> launchExternalUrl(Uri uri) async {
    try {
      final ProcessResult result;
      if (Platform.isMacOS) {
        result = await Process.run('open', [uri.toString()]);
      } else if (Platform.isWindows) {
        result = await Process.run('cmd', ['/c', 'start', '', uri.toString()]);
      } else if (Platform.isLinux) {
        result = await Process.run('xdg-open', [uri.toString()]);
      } else {
        return false;
      }
      return result.exitCode == 0;
    } catch (_) {
      return false;
    }
  }
}
