import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:invox/services/google_oauth_client.dart';

import 'fake_secret_store.dart';

void main() {
  test('stored session is shared by concurrent loads and removed on signOut',
      () async {
    final dir = await Directory.systemTemp.createTemp('invox_oauth_');
    addTearDown(() => dir.delete(recursive: true));
    await File('${dir.path}/oauth_session.json').writeAsString(jsonEncode({
      'user': {'id': '1', 'email': 'a@b.c', 'displayName': 'A'},
      'accessToken': 'tok',
      'expiresAt': DateTime.now().add(const Duration(hours: 1)).toIso8601String(),
    }));
    final client = GoogleOAuthClient(secretStore: FakeSecretStore(), storageDirectory: dir, isIosOverride: false);
    final users = await Future.wait([
      client.currentUser(),
      client.currentUser(),
      client.getValidAccessToken(),
    ]);
    expect((users[0] as dynamic).email, 'a@b.c');
    expect(users[2], 'tok');
    await client.signOut();
    expect(await client.currentUser(), isNull);
    expect(File('${dir.path}/oauth_session.json').existsSync(), isFalse);
  });
}
