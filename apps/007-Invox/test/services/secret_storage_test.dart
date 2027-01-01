import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/services/file_settings_store.dart';
import 'package:invox/services/google_oauth_client.dart';

import '../fake_secret_store.dart';

void main() {
  late Directory dir;
  late FakeSecretStore secrets;

  setUp(() async {
    dir = await Directory.systemTemp.createTemp('invox_secrets');
    secrets = FakeSecretStore();
  });

  tearDown(() => dir.delete(recursive: true));

  String onDisk(String name) => File('${dir.path}/$name').readAsStringSync();

  group('AI API keys', () {
    FileLocalSettingsStore store() =>
        FileLocalSettingsStore(rootDirectory: dir, secretStore: secrets);

    Future<void> writeLegacy() => File('${dir.path}/preferences.json')
        .writeAsString(jsonEncode({
          'aiConfig': {'geminiApiKey': 'AIza-old', 'openaiApiKey': 'sk-old'},
        }));

    test('are never written to the preferences file', () async {
      await store().savePreferences(
        AppPreferences(
          aiConfig: const AiProviderConfig(
            geminiApiKey: 'AIza-new',
            openaiApiKey: 'sk-new',
          ),
        ),
      );

      expect(onDisk('preferences.json'), isNot(contains('AIza-new')));
      expect(onDisk('preferences.json'), isNot(contains('sk-new')));
      final loaded = await store().loadPreferences();
      expect(loaded.aiConfig.geminiApiKey, 'AIza-new');
      expect(loaded.aiConfig.openaiApiKey, 'sk-new');
    });

    test('saved by earlier builds move out of the file', () async {
      await writeLegacy();

      final loaded = await store().loadPreferences();

      expect(loaded.aiConfig.geminiApiKey, 'AIza-old');
      expect(secrets.values.values, containsAll(['AIza-old', 'sk-old']));
      expect(onDisk('preferences.json'), isNot(contains('AIza-old')));
      expect(onDisk('preferences.json'), isNot(contains('sk-old')));
    });

    test('survive when the keychain refuses them', () async {
      await writeLegacy();
      secrets.failWrites = true;

      final loaded = await store().loadPreferences();
      await store().savePreferences(loaded);

      expect((await store().loadPreferences()).aiConfig.openaiApiKey, 'sk-old');
    });
  });

  group('Google session', () {
    GoogleOAuthClient client() => GoogleOAuthClient(
      storageDirectory: dir,
      secretStore: secrets,
      isIosOverride: false,
    );

    File legacy() => File('${dir.path}/oauth_session.json');

    Future<void> writeLegacy() => legacy().writeAsString(jsonEncode({
      'user': {'id': '1', 'email': 'a@b.c', 'displayName': 'A'},
      'accessToken': 'tok',
      'refreshToken': 'refresh',
      'expiresAt': DateTime.now()
          .add(const Duration(hours: 1))
          .toIso8601String(),
    }));

    test('from earlier builds moves out of the file and stays signed in',
        () async {
      await writeLegacy();

      expect(await client().getValidAccessToken(), 'tok');
      expect(legacy().existsSync(), isFalse);
      expect((await client().currentUser())?.email, 'a@b.c');
    });

    test('stays in the file when the keychain refuses it', () async {
      await writeLegacy();
      secrets.failWrites = true;

      expect(await client().getValidAccessToken(), 'tok');
      expect(legacy().existsSync(), isTrue);
    });

    test('can be signed out even when the keychain refuses', () async {
      await writeLegacy();
      secrets.failWrites = true;
      final signedIn = client();
      await signedIn.currentUser();

      await signedIn.signOut();

      expect(await client().currentUser(), isNull);
      expect(legacy().existsSync(), isFalse);
    });

    test('is gone everywhere after sign out', () async {
      await writeLegacy();
      final signedIn = client();
      await signedIn.currentUser();

      await signedIn.signOut();

      expect(await client().currentUser(), isNull);
      expect(secrets.values, isEmpty);
    });
  });
}
