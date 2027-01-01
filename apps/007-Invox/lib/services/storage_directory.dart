import 'dart:io';

/// Where Invox keeps batches, images and settings on each platform.
Directory resolveStorageDirectory({
  required String operatingSystem,
  required Map<String, String> environment,
  required Directory systemTemp,
}) {
  final homeDir = environment['HOME'];
  if (operatingSystem == 'macos' && homeDir != null && homeDir.isNotEmpty) {
    return Directory('$homeDir/Library/Application Support/Invox');
  }
  if (operatingSystem == 'windows') {
    final appData = environment['APPDATA'];
    if (appData != null && appData.isNotEmpty) {
      return Directory('$appData\\Invox');
    }
  }
  // iOS does not promise HOME; the app's tmp/ and Documents/ are siblings.
  if (operatingSystem == 'ios') {
    return Directory('${systemTemp.parent.path}/Documents/invox_batches');
  }
  return Directory('${systemTemp.path}/invox_batches');
}

/// Earlier iOS builds saved into tmp/, which the system may purge. Moves that
/// data into [target] without replacing anything already there.
Future<void> migrateLegacyStorage({
  required Directory legacy,
  required Directory target,
}) async {
  if (!await legacy.exists()) return;
  if (!await target.exists()) {
    await target.parent.create(recursive: true);
    await legacy.rename(target.path);
    return;
  }
  await for (final entry in legacy.list()) {
    final name = entry.uri.pathSegments.lastWhere((s) => s.isNotEmpty);
    final path = '${target.path}/$name';
    if (entry is Directory) {
      await migrateLegacyStorage(legacy: entry, target: Directory(path));
    } else if (!await File(path).exists()) {
      await entry.rename(path);
    }
  }
  if (await legacy.list().isEmpty) await legacy.delete();
}
