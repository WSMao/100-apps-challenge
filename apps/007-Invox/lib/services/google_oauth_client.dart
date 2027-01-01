import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:crypto/crypto.dart' as crypto;
import 'package:flutter/foundation.dart' show debugPrint;
import 'package:flutter/services.dart';

import '../domain/models.dart';
import '../domain/ports.dart';
import 'desktop_url_launcher.dart';
import 'google_sheets_client.dart';

/// Exception raised when Google OAuth sign-in is cancelled or fails.
class GoogleOAuthException implements Exception {
  const GoogleOAuthException(this.message, {this.cancelled = false});

  final String message;
  final bool cancelled;

  @override
  String toString() => 'GoogleOAuthException($message)';
}

/// Configuration for Google OAuth 2.0 (iOS + Desktop).
class GoogleOAuthConfig {
  const GoogleOAuthConfig({
    this.iosClientId = defaultIosClientId,
    this.desktopClientId = defaultDesktopClientId,
    this.desktopClientSecret = defaultDesktopClientSecret,
  });

  static const String _builtinIosClientId =
      '889720943641-i0l08gfc83ni5arbmvqurb7cs7bstu3p.apps.googleusercontent.com';
  static const String _builtinDesktopClientId =
      '889720943641-vdkflkim32qr925ghvokd7donoj6albk.apps.googleusercontent.com';

  static const String defaultIosClientId = String.fromEnvironment(
    'GOOGLE_OAUTH_CLIENT_ID_IOS',
    defaultValue: _builtinIosClientId,
  );

  static const String defaultDesktopClientId = String.fromEnvironment(
    'GOOGLE_OAUTH_CLIENT_ID_DESKTOP',
    defaultValue: _builtinDesktopClientId,
  );

  static String _sanitizeClientId(String candidate, String fallback) {
    final trimmed = candidate.trim();
    if (trimmed.isEmpty || trimmed.startsWith('your-')) return fallback;
    return trimmed;
  }

  String get effectiveIosClientId =>
      _sanitizeClientId(iosClientId, _builtinIosClientId);

  String get effectiveDesktopClientId =>
      _sanitizeClientId(desktopClientId, _builtinDesktopClientId);

  /// Optional Desktop OAuth Client Secret (Google's token endpoint requires
  /// `client_secret` for Desktop app OAuth clients). Supply via
  /// `--dart-define=GOOGLE_OAUTH_CLIENT_SECRET_DESKTOP=...` or local `.env`.
  static const String defaultDesktopClientSecret = String.fromEnvironment(
    'GOOGLE_OAUTH_CLIENT_SECRET_DESKTOP',
  );

  static const List<String> scopes = [
    'openid',
    'email',
    'profile',
    kGoogleDriveFileScope,
  ];

  final String iosClientId;
  final String desktopClientId;
  final String desktopClientSecret;

  /// Reversed iOS client ID used as custom URL scheme in `Info.plist`.
  /// Example: `123-abc.apps.googleusercontent.com` ->
  /// `com.googleusercontent.apps.123-abc`.
  String get iosCallbackScheme {
    const suffix = '.apps.googleusercontent.com';
    final effective = effectiveIosClientId;
    if (effective.endsWith(suffix)) {
      final prefix = effective.substring(
        0,
        effective.length - suffix.length,
      );
      return 'com.googleusercontent.apps.$prefix';
    }
    return effective;
  }

  /// Resolves desktop client secret from compile-time define, process env, or
  /// an optional local gitignored `.env` file when running in development.
  static bool _envSecretLoaded = false;
  static String _envSecretCache = '';

  String resolveDesktopClientSecret() {
    if (desktopClientSecret.isNotEmpty) return desktopClientSecret;
    final fromEnv =
        Platform.environment['GOOGLE_OAUTH_CLIENT_SECRET_DESKTOP'] ??
        Platform.environment['GOOGLE_OAUTH_CLIENT_SECRET_WINDOWS'] ??
        '';
    if (fromEnv.isNotEmpty) return fromEnv;
    if (_envSecretLoaded) return _envSecretCache;
    _envSecretLoaded = true;
    try {
      final envFile = File('.env');
      if (envFile.existsSync()) {
        for (final rawLine in envFile.readAsLinesSync()) {
          final line = rawLine.trim();
          if (line.isEmpty || line.startsWith('#')) continue;
          final eq = line.indexOf('=');
          if (eq <= 0) continue;
          final key = line.substring(0, eq).trim();
          final value = line.substring(eq + 1).trim();
          if ((key == 'GOOGLE_OAUTH_CLIENT_SECRET_DESKTOP' ||
                  key == 'GOOGLE_OAUTH_CLIENT_SECRET_WINDOWS') &&
              value.isNotEmpty) {
            _envSecretCache = value;
            return value;
          }
        }
      }
    } catch (_) {
      // Ignore missing or unreadable .env in sandboxed release builds.
    }
    return _envSecretCache;
  }
}

class _OAuthSession {
  const _OAuthSession({
    required this.user,
    required this.accessToken,
    required this.expiresAt,
    this.refreshToken,
  });

  final GoogleUser user;
  final String accessToken;
  final DateTime expiresAt;
  final String? refreshToken;

  Map<String, Object?> toJson() => {
    'user': {
      'id': user.id,
      'email': user.email,
      'displayName': user.displayName,
    },
    'accessToken': accessToken,
    'expiresAt': expiresAt.toIso8601String(),
    if (refreshToken != null) 'refreshToken': refreshToken,
  };

  static _OAuthSession? fromJson(Map<String, Object?> json) {
    final userRaw = json['user'];
    if (userRaw is! Map<Object?, Object?>) return null;
    final userMap = userRaw.cast<String, Object?>();
    final accessToken = (json['accessToken'] as String?) ?? '';
    final expiresAt = DateTime.tryParse((json['expiresAt'] as String?) ?? '');
    if (accessToken.isEmpty || expiresAt == null) return null;
    return _OAuthSession(
      user: GoogleUser(
        id: (userMap['id'] as String?) ?? '',
        email: (userMap['email'] as String?) ?? '',
        displayName: (userMap['displayName'] as String?) ?? '',
      ),
      accessToken: accessToken,
      expiresAt: expiresAt,
      refreshToken: json['refreshToken'] as String?,
    );
  }
}

/// Real Google OAuth 2.0 + PKCE S256 client supporting:
/// - **iOS**: Native `ASWebAuthenticationSession` via `com.invox.oauth/methods`
///   (public client, no client_secret required).
/// - **Desktop (macOS / Windows / Linux)**: RFC 8252 loopback HTTP listener on
///   `127.0.0.1` + system browser.
class GoogleOAuthClient implements GoogleAuthClient {
  GoogleOAuthClient({
    required this.storageDirectory,
    required this.secretStore,
    this.config = const GoogleOAuthConfig(),
    ExternalUrlLauncher? desktopUrlLauncher,
    HttpClient? httpClient,
    MethodChannel? iosOAuthChannel,
    this.isIosOverride,
  }) : _desktopUrlLauncher = desktopUrlLauncher ?? const DesktopUrlLauncher(),
       _httpClientOverride = httpClient,
       _iosChannel =
           iosOAuthChannel ?? const MethodChannel('com.invox.oauth/methods');

  static const String _authEndpoint =
      'https://accounts.google.com/o/oauth2/v2/auth';
  static const String _tokenEndpoint = 'https://oauth2.googleapis.com/token';
  static const String _userInfoEndpoint =
      'https://www.googleapis.com/oauth2/v3/userinfo';

  final Directory storageDirectory;
  final SecretStore secretStore;
  final GoogleOAuthConfig config;
  final ExternalUrlLauncher _desktopUrlLauncher;
  final HttpClient? _httpClientOverride;
  HttpClient? _lazyHttpClient;
  HttpClient get _httpClient =>
      _httpClientOverride ?? (_lazyHttpClient ??= HttpClient());
  static const Duration _httpTimeout = Duration(seconds: 20);
  final MethodChannel _iosChannel;
  final bool? isIosOverride;

  _OAuthSession? _session;
  Future<void>? _loadFuture;
  Future<String?>? _refreshFuture;
  int _epoch = 0;

  bool get _isIos => isIosOverride ?? Platform.isIOS;
  File get _sessionFile => File('${storageDirectory.path}/oauth_session.json');

  Future<void> _ensureLoaded() => _loadFuture ??= _loadSessionFromDisk();

  Future<void> _loadSessionFromDisk() async {
    // A file exists only before migration or after a refused keychain write,
    // so it is newer than anything the keychain holds.
    final file = _sessionFile;
    try {
      final inFile = await file.exists();
      final json = inFile
          ? await file.readAsString()
          : await secretStore.read(_sessionKey);
      if (json == null) return;
      final raw = jsonDecode(json);
      if (raw is Map<Object?, Object?>) {
        _session ??= _OAuthSession.fromJson(raw.cast<String, Object?>());
      }
      if (inFile && _session != null && await _saveToKeychain(json)) {
        await file.delete();
      }
    } catch (e) {
      debugPrint('Invox could not load the session: ${e.runtimeType}');
    }
  }

  Future<void> _restrictPermissions(
    FileSystemEntity entity,
    String mode,
  ) async {
    if (Platform.isWindows) return;
    try {
      await Process.run('chmod', [mode, entity.path]);
    } catch (_) {
      // Best effort: sandboxed environments may not allow spawning chmod.
    }
  }

  static const _sessionKey = 'googleOAuthSession';

  Future<void> _persistSession(_OAuthSession? session) async {
    _session = session;
    final file = _sessionFile;
    if (session == null) {
      if (await file.exists()) {
        await file.delete();
      }
      try {
        await secretStore.write(_sessionKey, null);
      } catch (e) {
        debugPrint('Invox could not clear the session: ${e.runtimeType}');
      }
      return;
    }
    final json = jsonEncode(session.toJson());
    if (await _saveToKeychain(json)) {
      if (await file.exists()) {
        await file.delete();
      }
      return;
    }
    // The keychain refused it: keep the file so the user stays signed in.
    await storageDirectory.create(recursive: true);
    await _restrictPermissions(storageDirectory, '700');
    final tmp = File('${file.path}.tmp');
    await tmp.writeAsString(json, flush: true);
    await _restrictPermissions(tmp, '600');
    await tmp.rename(file.path);
  }

  Future<bool> _saveToKeychain(String json) async {
    try {
      await secretStore.write(_sessionKey, json);
      return true;
    } catch (e) {
      debugPrint('Invox could not save the session: ${e.runtimeType}');
      return false;
    }
  }

  @override
  Future<GoogleUser?> currentUser() async {
    await _ensureLoaded();
    return _session?.user;
  }

  /// Returns a valid OAuth 2.0 Bearer access token, automatically refreshing
  /// via `refresh_token` when close to expiration.
  Future<String?> getValidAccessToken() async {
    await _ensureLoaded();
    final session = _session;
    if (session == null) return null;

    if (DateTime.now().isBefore(
      session.expiresAt.subtract(const Duration(minutes: 2)),
    )) {
      return session.accessToken;
    }

    final refreshToken = session.refreshToken;
    if (refreshToken == null || refreshToken.isEmpty) {
      return session.accessToken;
    }

    final inflight = _refreshFuture;
    if (inflight != null) return inflight;
    final epoch = _epoch;
    final future = _refresh(session, refreshToken, epoch);
    _refreshFuture = future;
    try {
      return await future;
    } finally {
      if (identical(_refreshFuture, future)) _refreshFuture = null;
    }
  }

  Future<String?> _refresh(
    _OAuthSession session,
    String refreshToken,
    int epoch,
  ) async {
    final clientId = _isIos
        ? config.effectiveIosClientId
        : config.effectiveDesktopClientId;
    final form = <String, String>{
      'client_id': clientId,
      'grant_type': 'refresh_token',
      'refresh_token': refreshToken,
    };
    if (!_isIos) {
      final secret = config.resolveDesktopClientSecret();
      if (secret.isNotEmpty) {
        form['client_secret'] = secret;
      }
    }

    final tokenData = await _postForm(Uri.parse(_tokenEndpoint), form);
    if (epoch != _epoch) return null; // signed out while refreshing
    final newAccessToken = (tokenData['access_token'] as String?) ?? '';
    if (newAccessToken.isEmpty) {
      throw const GoogleOAuthException('Google 登入憑證已過期，請重新登入。');
    }
    final expiresIn = (tokenData['expires_in'] as num?)?.toInt() ?? 3600;
    final updated = _OAuthSession(
      user: session.user,
      accessToken: newAccessToken,
      expiresAt: DateTime.now().add(Duration(seconds: expiresIn)),
      refreshToken: (tokenData['refresh_token'] as String?) ?? refreshToken,
    );
    if (epoch != _epoch) return null;
    await _persistSession(updated);
    return updated.accessToken;
  }

  @override
  Future<GoogleUser> signIn() async {
    final codeVerifier = generateCodeVerifier();
    final codeChallenge = computeCodeChallenge(codeVerifier);
    final state = generateCodeVerifier(length: 24);

    if (_isIos) {
      return _signInIos(
        codeVerifier: codeVerifier,
        codeChallenge: codeChallenge,
        state: state,
      );
    }
    return _signInDesktop(
      codeVerifier: codeVerifier,
      codeChallenge: codeChallenge,
      state: state,
    );
  }

  @override
  Future<void> signOut() async {
    _epoch++;
    _refreshFuture = null;
    await _ensureLoaded();
    await _persistSession(null);
  }

  Future<GoogleUser> _signInIos({
    required String codeVerifier,
    required String codeChallenge,
    required String state,
  }) async {
    final scheme = config.iosCallbackScheme;
    final redirectUri = '$scheme:/oauth2redirect/google';
    final authUri = _buildAuthUri(
      clientId: config.effectiveIosClientId,
      redirectUri: redirectUri,
      codeChallenge: codeChallenge,
      state: state,
    );

    final String? callbackUrl;
    try {
      callbackUrl = await _iosChannel.invokeMethod<String>('authenticate', {
        'authUrl': authUri.toString(),
        'callbackScheme': scheme,
      });
    } on PlatformException catch (e) {
      if (e.code == 'CANCELLED') {
        throw const GoogleOAuthException('已取消 Google 登入', cancelled: true);
      }
      throw GoogleOAuthException(e.message ?? 'iOS Google 登入失敗');
    }

    if (callbackUrl == null || callbackUrl.isEmpty) {
      throw const GoogleOAuthException('已取消 Google 登入', cancelled: true);
    }

    final code = _extractAuthorizationCode(
      Uri.parse(callbackUrl),
      expectedState: state,
    );
    return _exchangeCodeAndLoadUser(
      clientId: config.effectiveIosClientId,
      redirectUri: redirectUri,
      code: code,
      codeVerifier: codeVerifier,
    );
  }

  Future<GoogleUser> _signInDesktop({
    required String codeVerifier,
    required String codeChallenge,
    required String state,
  }) async {
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    final redirectUri = 'http://127.0.0.1:${server.port}/oauth2redirect';
    final authUri = _buildAuthUri(
      clientId: config.effectiveDesktopClientId,
      redirectUri: redirectUri,
      codeChallenge: codeChallenge,
      state: state,
    );

    try {
      final launched = await _desktopUrlLauncher.launchExternalUrl(authUri);
      if (!launched) {
        throw const GoogleOAuthException('無法開啟系統瀏覽器進行 Google 登入');
      }

      Uri? callbackUri;
      await for (final request in server.timeout(const Duration(minutes: 3))) {
        if (request.uri.path != '/oauth2redirect') {
          request.response
            ..statusCode = HttpStatus.notFound
            ..close();
          continue;
        }
        callbackUri = request.uri;
        final hasError = request.uri.queryParameters.containsKey('error');
        request.response
          ..statusCode = HttpStatus.ok
          ..headers.contentType = ContentType.html
          ..write(
            hasError
                ? '<!doctype html><html><meta charset="utf-8"><body style="font-family:-apple-system,sans-serif;text-align:center;padding:48px;"><h2>Google 登入未完成</h2><p>您可以關閉此分頁並返回 Invox。</p></body></html>'
                : '<!doctype html><html><meta charset="utf-8"><body style="font-family:-apple-system,sans-serif;text-align:center;padding:48px;"><h2>Invox 登入成功</h2><p>您現在可以關閉此分頁並返回 Invox 桌機版。</p></body></html>',
          );
        await request.response.close();
        break;
      }

      if (callbackUri == null) {
        throw const GoogleOAuthException('Google 登入逾時或已取消', cancelled: true);
      }

      final code = _extractAuthorizationCode(callbackUri, expectedState: state);
      return await _exchangeCodeAndLoadUser(
        clientId: config.effectiveDesktopClientId,
        clientSecret: config.resolveDesktopClientSecret(),
        redirectUri: redirectUri,
        code: code,
        codeVerifier: codeVerifier,
      );
    } on TimeoutException {
      throw const GoogleOAuthException('Google 登入逾時，請再試一次', cancelled: true);
    } finally {
      await server.close(force: true);
    }
  }

  Uri _buildAuthUri({
    required String clientId,
    required String redirectUri,
    required String codeChallenge,
    required String state,
  }) {
    return Uri.parse(_authEndpoint).replace(
      queryParameters: {
        'client_id': clientId,
        'redirect_uri': redirectUri,
        'response_type': 'code',
        'scope': GoogleOAuthConfig.scopes.join(' '),
        'code_challenge': codeChallenge,
        'code_challenge_method': 'S256',
        'state': state,
        'access_type': 'offline',
        'prompt': 'consent select_account',
      },
    );
  }

  String _extractAuthorizationCode(Uri uri, {required String expectedState}) {
    final error = uri.queryParameters['error'];
    if (error != null && error.isNotEmpty) {
      throw GoogleOAuthException(
        error == 'access_denied' ? '已取消 Google 授權' : 'Google 授權失敗：$error',
        cancelled: error == 'access_denied',
      );
    }
    final state = uri.queryParameters['state'];
    if (state != expectedState) {
      throw const GoogleOAuthException('OAuth 驗證狀態不符，請重新登入');
    }
    final code = uri.queryParameters['code'];
    if (code == null || code.isEmpty) {
      throw const GoogleOAuthException('未收到 Google 授權碼');
    }
    return code;
  }

  Future<GoogleUser> _exchangeCodeAndLoadUser({
    required String clientId,
    String clientSecret = '',
    required String redirectUri,
    required String code,
    required String codeVerifier,
  }) async {
    final form = <String, String>{
      'client_id': clientId,
      'code': code,
      'code_verifier': codeVerifier,
      'grant_type': 'authorization_code',
      'redirect_uri': redirectUri,
      if (clientSecret.isNotEmpty) 'client_secret': clientSecret,
    };

    final tokenData = await _postForm(Uri.parse(_tokenEndpoint), form);
    final accessToken = (tokenData['access_token'] as String?) ?? '';
    if (accessToken.isEmpty) {
      final errDesc =
          (tokenData['error_description'] ?? tokenData['error'] ?? '無法取得憑證')
              .toString();
      if (errDesc.contains('client_secret')) {
        throw const GoogleOAuthException(
          '桌機版 Google OAuth 需要設定 Desktop Client Secret（請在 .env 或 --dart-define 填入 GOOGLE_OAUTH_CLIENT_SECRET_DESKTOP）',
        );
      }
      throw GoogleOAuthException('Google 登入失敗：$errDesc');
    }

    final expiresIn = (tokenData['expires_in'] as num?)?.toInt() ?? 3600;
    final refreshToken = tokenData['refresh_token'] as String?;

    final userInfo = await _getJson(
      Uri.parse(_userInfoEndpoint),
      headers: {'Authorization': 'Bearer $accessToken'},
    );
    final user = GoogleUser(
      id: (userInfo['sub'] ?? 'google-user').toString(),
      email: (userInfo['email'] ?? '').toString(),
      displayName: (userInfo['name'] ?? userInfo['email'] ?? 'Google User')
          .toString(),
    );

    await _persistSession(
      _OAuthSession(
        user: user,
        accessToken: accessToken,
        expiresAt: DateTime.now().add(Duration(seconds: expiresIn)),
        refreshToken: refreshToken,
      ),
    );
    return user;
  }

  Future<Map<String, dynamic>> _postForm(
    Uri uri,
    Map<String, String> form,
  ) async {
    final request = await _httpClient.postUrl(uri).timeout(_httpTimeout);
    request.headers.contentType = ContentType(
      'application',
      'x-www-form-urlencoded',
      charset: 'utf-8',
    );
    final encoded = form.entries
        .map(
          (e) =>
              '${Uri.encodeQueryComponent(e.key)}=${Uri.encodeQueryComponent(e.value)}',
        )
        .join('&');
    request.write(encoded);
    final response = await request.close().timeout(_httpTimeout);
    final body = await response
        .transform(utf8.decoder)
        .join()
        .timeout(_httpTimeout);
    return _decodeJsonResponse(response.statusCode, body);
  }

  Future<Map<String, dynamic>> _getJson(
    Uri uri, {
    required Map<String, String> headers,
  }) async {
    final request = await _httpClient.getUrl(uri).timeout(_httpTimeout);
    headers.forEach(request.headers.set);
    final response = await request.close().timeout(_httpTimeout);
    final body = await response
        .transform(utf8.decoder)
        .join()
        .timeout(_httpTimeout);
    return _decodeJsonResponse(response.statusCode, body);
  }

  Map<String, dynamic> _decodeJsonResponse(int statusCode, String body) {
    Object? decoded;
    try {
      decoded = body.trim().isEmpty ? const {} : jsonDecode(body);
    } on FormatException {
      throw GoogleOAuthException('Google 回應格式錯誤 (HTTP $statusCode)');
    }
    final map = decoded is Map
        ? decoded.cast<String, dynamic>()
        : const <String, dynamic>{};
    if (statusCode < 200 || statusCode >= 300) {
      final desc =
          (map['error_description'] ?? map['error'] ?? 'HTTP $statusCode')
              .toString();
      if (desc.contains('client_secret')) {
        throw const GoogleOAuthException(
          '桌機版 Google OAuth 需要設定 Desktop Client Secret（請在 .env 或 --dart-define 填入 GOOGLE_OAUTH_CLIENT_SECRET_DESKTOP）',
        );
      }
      throw GoogleOAuthException('Google 登入失敗：$desc');
    }
    return map;
  }

  /// Generates a cryptographically random PKCE code verifier (RFC 7636).
  static String generateCodeVerifier({int length = 64}) {
    const charset =
        'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
    final rng = Random.secure();
    return List.generate(
      length,
      (_) => charset[rng.nextInt(charset.length)],
    ).join();
  }

  /// Computes the base64url (no padding) SHA-256 PKCE code challenge.
  static String computeCodeChallenge(String verifier) {
    final digest = crypto.sha256.convert(utf8.encode(verifier));
    return base64UrlEncode(digest.bytes).replaceAll('=', '');
  }
}
