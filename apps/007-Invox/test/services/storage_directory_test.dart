import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:invox/services/storage_directory.dart';

void main() {
  test('iOS keeps data in Documents even when HOME is not set', () {
    final dir = resolveStorageDirectory(
      operatingSystem: 'ios',
      environment: const {},
      systemTemp: Directory('/var/mobile/Containers/Data/Application/ABC/tmp/'),
    );

    expect(
      dir.path,
      '/var/mobile/Containers/Data/Application/ABC/Documents/invox_batches',
    );
  });

  group('data left in tmp/ by earlier builds', () {
    late Directory root;
    late Directory legacy;
    late Directory target;

    setUp(() async {
      root = await Directory.systemTemp.createTemp('invox_migrate');
      legacy = Directory('${root.path}/tmp/invox_batches');
      target = Directory('${root.path}/Documents/invox_batches');
      await File('${legacy.path}/history_batches.json')
          .create(recursive: true)
          .then((f) => f.writeAsString('old history'));
      await File('${legacy.path}/images/b1/inv-1.jpg')
          .create(recursive: true)
          .then((f) => f.writeAsString('photo'));
    });

    tearDown(() => root.delete(recursive: true));

    test('moves batches and images into Documents', () async {
      await migrateLegacyStorage(legacy: legacy, target: target);

      expect(
        await File('${target.path}/history_batches.json').readAsString(),
        'old history',
      );
      expect(
        await File('${target.path}/images/b1/inv-1.jpg').readAsString(),
        'photo',
      );
      expect(await legacy.exists(), isFalse);
    });

    test('never replaces a file already in Documents', () async {
      await File('${target.path}/history_batches.json')
          .create(recursive: true)
          .then((f) => f.writeAsString('new history'));

      await migrateLegacyStorage(legacy: legacy, target: target);

      expect(
        await File('${target.path}/history_batches.json').readAsString(),
        'new history',
      );
      expect(
        await File('${target.path}/images/b1/inv-1.jpg').readAsString(),
        'photo',
      );
      expect(
        await File('${legacy.path}/history_batches.json').readAsString(),
        'old history',
      );
    });
  });
}
