import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import '../domain/field_schema.dart';
import '../domain/invoice_field_formatters.dart';
import '../domain/models.dart';
import '../domain/ports.dart';
import 'desktop_ocr_service.dart';

/// Exception thrown when BYOK AI invoice recognition fails or is unconfigured.
class AiRecognitionException implements Exception {
  const AiRecognitionException(this.message);

  final String message;

  @override
  String toString() => message;
}

class AiHttpResponse {
  const AiHttpResponse({required this.statusCode, required this.body});

  final int statusCode;
  final String body;
}

typedef AiHttpPost = Future<AiHttpResponse> Function(
  Uri uri, {
  required Map<String, String> headers,
  required Map<String, Object?> body,
});

/// Production BYOK (Bring Your Own Key) [AiInvoiceFixer] supporting both
/// Google Gemini and OpenAI REST APIs across all three [AiFixMode]s.
class ByokAiInvoiceFixer implements AiInvoiceFixer {
  ByokAiInvoiceFixer({
    required this.configProvider,
    required this.schemaProvider,
    required this.dateFormatProvider,
    this.ocrService,
    this.httpPost,
    this.timeout = const Duration(seconds: 45),
  });

  final AiProviderConfig Function() configProvider;
  final FieldSchema Function() schemaProvider;
  final InvoiceDateFormat Function() dateFormatProvider;
  final DesktopOcrService? ocrService;
  final AiHttpPost? httpPost;
  final Duration timeout;

  HttpClient? _lazyHttpClient;
  HttpClient get _httpClient => _lazyHttpClient ??= HttpClient();

  @override
  Future<String> testConnection() async {
    final config = _requireConfig();
    const prompt = 'Respond with JSON: {"ok": true}';
    final parsed = await _callProviderJson(
      config: config,
      prompt: prompt,
      imageBytes: null,
      mimeType: null,
    );
    if (parsed.isEmpty) {
      throw const AiRecognitionException('模型回應空白，請確認模型名稱是否正確');
    }
    return '連線成功（${config.provider.displayName} / ${config.activeModel}）';
  }

  @override
  Future<InvoiceDocument> fixInvoice(
    InvoiceDocument document, {
    required AiFixMode mode,
  }) async {
    final config = _requireConfig();
    final schema = schemaProvider();

    switch (mode) {
      case AiFixMode.ocrText:
        final ocrText = await _resolveOcrText(document);
        if (ocrText.isEmpty) {
          throw const AiRecognitionException(
            '此發票尚無 OCR 文字資料，請改選「以圖片進行辨識」或「自動先文字後圖片」',
          );
        }
        return _recognizeFromText(
          config: config,
          schema: schema,
          document: document,
          ocrText: ocrText,
        );

      case AiFixMode.fullImage:
        final image = await _resolveImageBytes(document);
        if (image == null) {
          throw const AiRecognitionException('找不到發票原圖檔案，無法以圖片進行辨識');
        }
        return _recognizeFromImage(
          config: config,
          schema: schema,
          document: document,
          imageBytes: image.$1,
          mimeType: image.$2,
        );

      case AiFixMode.autoTextThenImage:
        var candidate = document;
        final ocrText = await _resolveOcrText(document);
        if (ocrText.isNotEmpty) {
          candidate = await _recognizeFromText(
            config: config,
            schema: schema,
            document: document,
            ocrText: ocrText,
          );
          final missing = schema.missingRequiredFields(
            candidate.toFieldValueMap(),
          );
          if (missing.isEmpty) {
            return candidate;
          }
        }
        final image = await _resolveImageBytes(document);
        if (image == null) {
          if (ocrText.isNotEmpty) return candidate;
          throw const AiRecognitionException('此發票缺少 OCR 文字與原圖檔案，無法執行 AI 辨識');
        }
        return _recognizeFromImage(
          config: config,
          schema: schema,
          document: candidate,
          imageBytes: image.$1,
          mimeType: image.$2,
        );
    }
  }

  AiProviderConfig _requireConfig() {
    final config = configProvider();
    if (!config.isConfigured) {
      throw AiRecognitionException(
        '尚未設定 ${config.provider.displayName} API Key，請先前往「設定 → AI 辨識設定」填入 Key',
      );
    }
    return config;
  }

  Future<String> _resolveOcrText(InvoiceDocument doc) async {
    final blocks = doc.rawOcrBlocks.isNotEmpty
        ? doc.rawOcrBlocks
        : doc.ocrOverlays;
    if (blocks.isNotEmpty) {
      return blocks
          .map((b) => b.text.trim())
          .where((t) => t.isNotEmpty)
          .join('\n');
    }
    if (ocrService != null &&
        ((doc.imagePath != null && doc.imagePath!.isNotEmpty) ||
            (doc.imageBytes != null && doc.imageBytes!.isNotEmpty))) {
      try {
        final boxes = await ocrService!.recognize(
          imagePath: doc.imagePath,
          imageBytes: doc.imageBytes,
          quarterTurns: doc.rotationQuarterTurns,
        );
        final text = boxes
            .map((b) => b.text.trim())
            .where((t) => t.isNotEmpty)
            .join('\n');
        if (text.isNotEmpty) return text;
      } catch (_) {
        // Ignore desktop OCR failure and let caller decide fallback.
      }
    }
    return '';
  }

  Future<(Uint8List, String)?> _resolveImageBytes(InvoiceDocument doc) async {
    Uint8List? bytes = doc.imageBytes;
    String path = doc.imagePath ?? '';
    if ((bytes == null || bytes.isEmpty) && path.isNotEmpty) {
      final file = File(path);
      if (await file.exists()) {
        bytes = await file.readAsBytes();
      }
    }
    if (bytes == null || bytes.isEmpty) return null;
    final lower = path.toLowerCase();
    final mime = lower.endsWith('.png')
        ? 'image/png'
        : lower.endsWith('.webp')
        ? 'image/webp'
        : 'image/jpeg';
    return (bytes, mime);
  }

  String _buildPrompt({
    required FieldSchema schema,
    required InvoiceDocument document,
    String? ocrText,
  }) {
    final enabled = schema.enabledFields;
    final fieldLines = [
      for (final f in enabled) '- "${f.key}": ${f.label}',
    ].join('\n');

    final dateFormat = dateFormatProvider();
    final isRocFormat =
        dateFormat == InvoiceDateFormat.rocSlash ||
        dateFormat == InvoiceDateFormat.rocDash;
    final dateRule = isRocFormat
        ? '- date：請依民國年格式「${dateFormat.patternLabel}」輸出（範例：${dateFormat.example}；若發票為西元年請換算為民國年，例如 2026 年為 115 年）'
        : '- date：請依西元年格式「${dateFormat.patternLabel}」輸出（範例：${dateFormat.example}；若發票為民國年請換算為西元年，例如民國 115 年為 2026 年）';

    final buffer = StringBuffer()
      ..writeln('你是專業的台灣統一發票與收據辨識助手。')
      ..writeln('請從提供的發票資料中擷取以下欄位，並只回傳一個合法的 JSON 物件（不要加上 markdown 程式碼區塊或額外說明）：')
      ..writeln(fieldLines)
      ..writeln('')
      ..writeln('格式規範：')
      ..writeln(dateRule)
      ..writeln('- invoiceNo：台灣發票號碼格式 AA-12345678（2 碼大寫英文 + 連字號「-」+ 8 碼數字；無論原始文字有無「-」，請一律自動補上「-」）')
      ..writeln('- sellerTaxId / buyerTaxId：8 碼純數字統編（不含英文或符號，保留開頭的 0）')
      ..writeln('- subtotal / tax / total：純整數數字字串，不含貨幣符號、千分位逗號「,」或 .00 小數')
      ..writeln('- 無法辨識的欄位請回傳空字串 ""，請勿猜測')
      ..writeln('')
      ..writeln('台灣發票辨識規則與結構參考：')
      ..writeln('1. 日期：若前方出現「中華民國」或「民國」，後方高機率為民國年/月/日；無標示時民國年通常為 100~199 年、西元年為 2000~2099 年。請忽略期別標題（如「115年03-04月」）與列印／有效期限。')
      ..writeln('2. 買方統編 vs 賣方統編：一張發票可能同時有買方與賣方兩組 8 碼統編，請綜合全文與前後「買 / 賣 / 買受人 / 營業人 / 統一發票專用章」字樣判讀。三聯式發票的開頭（上方）通常為買方資料，末端（下方／發票章）才是賣方資料。')
      ..writeln('3. 三聯式發票金額結構：中間區塊為各品項（數量 × 單價 = 品項金額），請勿誤判為總額；底部會依序出現「銷售額合計（未稅金額 subtotal）」、「營業稅（稅額 tax）」、「總計（總額 total）」，最後的「總計」以及「總計新臺幣」的中文大寫數字（如 壹萬零伍佰元整）皆代表最終總額，請互相交叉核對並確認 subtotal + tax = total。');

    if (ocrText != null && ocrText.isNotEmpty) {
      buffer
        ..writeln('')
        ..writeln('=== 發票 OCR 文字 ===')
        ..writeln(ocrText);
    }

    final existing = document.toFieldValueMap();
    final hints = existing.entries
        .where((e) => e.value.trim().isNotEmpty)
        .map((e) => '${e.key}=${e.value.trim()}')
        .join(', ');
    if (hints.isNotEmpty) {
      buffer
        ..writeln('')
        ..writeln('目前既有初辨資料（僅供參考，若與發票不符請以發票為準）：$hints');
    }
    return buffer.toString();
  }

  Future<InvoiceDocument> _recognizeFromText({
    required AiProviderConfig config,
    required FieldSchema schema,
    required InvoiceDocument document,
    required String ocrText,
  }) async {
    final prompt = _buildPrompt(
      schema: schema,
      document: document,
      ocrText: ocrText,
    );
    final json = await _callProviderJson(
      config: config,
      prompt: prompt,
      imageBytes: null,
      mimeType: null,
    );
    return _mergeJsonIntoDocument(document, schema, json);
  }

  Future<InvoiceDocument> _recognizeFromImage({
    required AiProviderConfig config,
    required FieldSchema schema,
    required InvoiceDocument document,
    required Uint8List imageBytes,
    required String mimeType,
  }) async {
    final prompt = _buildPrompt(schema: schema, document: document);
    final json = await _callProviderJson(
      config: config,
      prompt: prompt,
      imageBytes: imageBytes,
      mimeType: mimeType,
    );
    return _mergeJsonIntoDocument(document, schema, json);
  }

  Future<Map<String, Object?>> _callProviderJson({
    required AiProviderConfig config,
    required String prompt,
    required Uint8List? imageBytes,
    required String? mimeType,
  }) async {
    switch (config.provider) {
      case AiProvider.gemini:
        return _callGemini(
          apiKey: config.activeApiKey,
          model: config.activeModel,
          prompt: prompt,
          imageBytes: imageBytes,
          mimeType: mimeType,
        );
      case AiProvider.openai:
        return _callOpenAi(
          apiKey: config.activeApiKey,
          model: config.activeModel,
          prompt: prompt,
          imageBytes: imageBytes,
          mimeType: mimeType,
        );
    }
  }

  Future<Map<String, Object?>> _callGemini({
    required String apiKey,
    required String model,
    required String prompt,
    required Uint8List? imageBytes,
    required String? mimeType,
  }) async {
    final uri = Uri.parse(
      'https://generativelanguage.googleapis.com/v1beta/models/'
      '${Uri.encodeComponent(model)}:generateContent',
    ).replace(queryParameters: {'key': apiKey});

    final parts = <Map<String, Object?>>[
      {'text': prompt},
      if (imageBytes != null && mimeType != null)
        {
          'inline_data': {
            'mime_type': mimeType,
            'data': base64Encode(imageBytes),
          },
        },
    ];

    final response = await _postJson(
      uri,
      headers: const {'Content-Type': 'application/json'},
      body: {
        'contents': [
          {'parts': parts},
        ],
        'generationConfig': {
          'temperature': 0.1,
          'responseMimeType': 'application/json',
        },
      },
    );

    final decoded = _decodeResponseOrThrow(response, 'Gemini');
    final candidates = decoded['candidates'];
    if (candidates is! List || candidates.isEmpty) {
      throw const AiRecognitionException('Gemini 未回傳辨識結果');
    }
    final first = candidates.first;
    final content = first is Map ? first['content'] : null;
    final respParts = content is Map ? content['parts'] : null;
    final textBuffer = StringBuffer();
    if (respParts is List) {
      for (final p in respParts) {
        if (p is Map && p['text'] is String) {
          textBuffer.write(p['text'] as String);
        }
      }
    }
    return _extractJsonObject(textBuffer.toString());
  }

  Future<Map<String, Object?>> _callOpenAi({
    required String apiKey,
    required String model,
    required String prompt,
    required Uint8List? imageBytes,
    required String? mimeType,
  }) async {
    final uri = Uri.parse('https://api.openai.com/v1/chat/completions');
    final Object userContent = (imageBytes != null && mimeType != null)
        ? [
            {'type': 'text', 'text': prompt},
            {
              'type': 'image_url',
              'image_url': {
                'url': 'data:$mimeType;base64,${base64Encode(imageBytes)}',
              },
            },
          ]
        : prompt;

    final response = await _postJson(
      uri,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer $apiKey',
      },
      body: {
        'model': model,
        'temperature': 0.1,
        'response_format': {'type': 'json_object'},
        'messages': [
          {'role': 'user', 'content': userContent},
        ],
      },
    );

    final decoded = _decodeResponseOrThrow(response, 'OpenAI');
    final choices = decoded['choices'];
    if (choices is! List || choices.isEmpty) {
      throw const AiRecognitionException('OpenAI 未回傳辨識結果');
    }
    final first = choices.first;
    final message = first is Map ? first['message'] : null;
    final content = message is Map ? message['content']?.toString() ?? '' : '';
    return _extractJsonObject(content);
  }

  Future<AiHttpResponse> _postJson(
    Uri uri, {
    required Map<String, String> headers,
    required Map<String, Object?> body,
  }) async {
    if (httpPost != null) {
      return httpPost!(uri, headers: headers, body: body);
    }
    try {
      final request = await _httpClient.postUrl(uri).timeout(timeout);
      headers.forEach(request.headers.set);
      final encoded = utf8.encode(jsonEncode(body));
      request.headers.contentType = ContentType.json;
      request.contentLength = encoded.length;
      request.add(encoded);
      final response = await request.close().timeout(timeout);
      final text = await response
          .transform(utf8.decoder)
          .join()
          .timeout(timeout);
      return AiHttpResponse(statusCode: response.statusCode, body: text);
    } on TimeoutException {
      throw const AiRecognitionException('AI 服務連線逾時，請稍後再試');
    } catch (error) {
      throw AiRecognitionException('無法連線至 AI 服務：$error');
    }
  }

  Map<String, Object?> _decodeResponseOrThrow(
    AiHttpResponse response,
    String providerLabel,
  ) {
    Map<String, Object?> map = const {};
    try {
      final decoded = jsonDecode(response.body);
      if (decoded is Map) {
        map = decoded.cast<String, Object?>();
      }
    } catch (_) {}

    if (response.statusCode < 200 || response.statusCode >= 300) {
      final errorObj = map['error'];
      final detail = errorObj is Map
          ? (errorObj['message']?.toString() ?? 'HTTP ${response.statusCode}')
          : 'HTTP ${response.statusCode}';
      if (response.statusCode == 401 || response.statusCode == 403) {
        throw AiRecognitionException(
          '$providerLabel API Key 無效或權限不足（$detail）',
        );
      }
      if (response.statusCode == 429) {
        throw AiRecognitionException('$providerLabel 配額或頻率超過上限（$detail）');
      }
      throw AiRecognitionException('$providerLabel 辨識失敗：$detail');
    }
    return map;
  }

  static Map<String, Object?> _extractJsonObject(String raw) {
    var trimmed = raw.trim();
    if (trimmed.startsWith('```')) {
      final firstNewline = trimmed.indexOf('\n');
      if (firstNewline >= 0) {
        trimmed = trimmed.substring(firstNewline + 1);
      }
      if (trimmed.endsWith('```')) {
        trimmed = trimmed.substring(0, trimmed.length - 3).trim();
      }
    }
    final start = trimmed.indexOf('{');
    final end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      trimmed = trimmed.substring(start, end + 1);
    }
    try {
      final decoded = jsonDecode(trimmed);
      if (decoded is Map) {
        return decoded.cast<String, Object?>();
      }
    } catch (_) {}
    throw const AiRecognitionException('無法解析 AI 回傳的 JSON 結果');
  }

  InvoiceDocument _mergeJsonIntoDocument(
    InvoiceDocument document,
    FieldSchema schema,
    Map<String, Object?> parsed,
  ) {
    String pick(String key, String fallback, {bool numeric = false}) {
      final raw = parsed[key];
      if (raw == null) return fallback;
      var value = raw.toString().trim();
      if (value.isEmpty || value.toLowerCase() == 'null') return fallback;
      if (numeric) {
        value = value.replaceAll(RegExp(r'[^0-9.\-]'), '');
        if (value.isEmpty) return fallback;
      }
      return value;
    }

    final rawDate = pick(StandardFieldKeys.date, document.date);
    final formattedDate = rawDate.isNotEmpty
        ? dateFormatProvider().formatString(rawDate)
        : rawDate;

    final nextCustom = Map<String, String>.of(document.customFields);
    for (final field in schema.enabledFields) {
      if (field.isCustom) {
        final v = pick(field.key, nextCustom[field.key] ?? '');
        if (v.isNotEmpty) {
          nextCustom[field.key] = v;
        }
      }
    }

    final rawInvoiceNo = pick(StandardFieldKeys.invoiceNo, document.invoiceNo);
    final rawSellerTaxId = pick(
      StandardFieldKeys.sellerTaxId,
      document.sellerTaxId,
    );
    final rawBuyerTaxId = pick(
      StandardFieldKeys.buyerTaxId,
      document.buyerTaxId,
    );
    final rawSubtotal = pick(
      StandardFieldKeys.subtotal,
      document.subtotal,
      numeric: true,
    );
    final rawTax = pick(StandardFieldKeys.tax, document.tax, numeric: true);
    final rawTotal = pick(
      StandardFieldKeys.total,
      document.total,
      numeric: true,
    );

    return document.copyWith(
      date: formattedDate,
      invoiceNo: rawInvoiceNo.isNotEmpty
          ? InvoiceFieldNormalizer.normalizeInvoiceNo(rawInvoiceNo)
          : rawInvoiceNo,
      sellerTaxId: rawSellerTaxId.isNotEmpty
          ? InvoiceFieldNormalizer.normalizeTaxId(rawSellerTaxId)
          : rawSellerTaxId,
      buyerTaxId: rawBuyerTaxId.isNotEmpty
          ? InvoiceFieldNormalizer.normalizeTaxId(rawBuyerTaxId)
          : rawBuyerTaxId,
      sellerName: pick(StandardFieldKeys.sellerName, document.sellerName),
      subtotal: rawSubtotal.isNotEmpty
          ? InvoiceFieldNormalizer.normalizeAmount(rawSubtotal)
          : rawSubtotal,
      tax: rawTax.isNotEmpty
          ? InvoiceFieldNormalizer.normalizeAmount(rawTax)
          : rawTax,
      total: rawTotal.isNotEmpty
          ? InvoiceFieldNormalizer.normalizeAmount(rawTotal)
          : rawTotal,
      invoiceType: pick(StandardFieldKeys.invoiceType, document.invoiceType),
      itemSummary: pick(StandardFieldKeys.itemSummary, document.itemSummary),
      note: pick(StandardFieldKeys.note, document.note),
      customFields: nextCustom,
      recognitionSource: 'ai',
    );
  }
}
