import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:invox/domain/field_schema.dart';
import 'package:invox/domain/models.dart';
import 'package:invox/services/byok_ai_invoice_fixer.dart';
import 'package:invox/services/file_settings_store.dart';

import 'fake_secret_store.dart';

void main() {
  group('ByokAiInvoiceFixer', () {
    test('Gemini ocrText mode parses JSON, formats ROC date, and keeps leading-zero tax ID', () async {
      final requests = <(Uri, Map<String, String>, Map<String, Object?>)>[];
      final fixer = ByokAiInvoiceFixer(
        configProvider: () => const AiProviderConfig(
          provider: AiProvider.gemini,
          geminiApiKey: 'AIza-test-key',
          geminiModel: 'gemini-2.5-flash',
        ),
        schemaProvider: FieldSchema.defaults,
        dateFormatProvider: () => InvoiceDateFormat.rocDash,
        httpPost: (uri, {required headers, required body}) async {
          requests.add((uri, headers, body));
          return AiHttpResponse(
            statusCode: 200,
            body: jsonEncode({
              'candidates': [
                {
                  'content': {
                    'parts': [
                      {
                        'text': jsonEncode({
                          'date': '2026-11-28',
                          'invoiceNo': 'GH-09381399',
                          'sellerTaxId': '05076416',
                          'sellerName': '全家便利商店',
                          'subtotal': '95',
                          'tax': '5',
                          'total': '\$100',
                          'note': '影印紙',
                        }),
                      },
                    ],
                  },
                },
              ],
            }),
          );
        },
      );

      const doc = InvoiceDocument(
        id: 'doc-1',
        date: '',
        invoiceNo: '',
        sellerName: '',
        total: '',
        rawOcrBlocks: [
          OcrOverlayBox(
            text: 'GH-09381399 115-11-28 統編05076416 總計100',
            left: 0,
            top: 0,
            width: 1,
            height: 0.1,
          ),
        ],
      );

      final fixed = await fixer.fixInvoice(doc, mode: AiFixMode.ocrText);

      expect(requests.length, 1);
      expect(requests.single.$1.toString(), contains('gemini-2.5-flash:generateContent'));
      expect(requests.single.$1.queryParameters['key'], 'AIza-test-key');
      final promptPayload = jsonEncode(requests.single.$3);
      expect(promptPayload, contains('請依民國年格式「民國 YYY-MM-DD」輸出'));
      expect(promptPayload, contains('無法辨識的欄位請回傳空字串 \\"\\"，請勿猜測'));
      expect(fixed.date, '115-11-28');
      expect(fixed.invoiceNo, 'GH-09381399');
      expect(fixed.sellerTaxId, '05076416');
      expect(fixed.total, '100');
      expect(fixed.recognitionSource, 'ai');
    });

    test('OpenAI fullImage mode sends Bearer header and image_url data URI', () async {
      final requests = <(Uri, Map<String, String>, Map<String, Object?>)>[];
      final fixer = ByokAiInvoiceFixer(
        configProvider: () => const AiProviderConfig(
          provider: AiProvider.openai,
          openaiApiKey: 'sk-test-123',
          openaiModel: 'gpt-4o-mini',
        ),
        schemaProvider: FieldSchema.defaults,
        dateFormatProvider: () => InvoiceDateFormat.isoDash,
        httpPost: (uri, {required headers, required body}) async {
          requests.add((uri, headers, body));
          return AiHttpResponse(
            statusCode: 200,
            body: jsonEncode({
              'choices': [
                {
                  'message': {
                    'content': jsonEncode({
                      'date': '2026-12-21',
                      'invoiceNo': 'AB-12345678',
                      'total': '250',
                    }),
                  },
                },
              ],
            }),
          );
        },
      );

      final doc = InvoiceDocument(
        id: 'doc-2',
        date: '',
        invoiceNo: '',
        sellerName: '',
        total: '',
        imageBytes: Uint8List.fromList([0xFF, 0xD8, 0xFF, 0xE0]),
      );

      final fixed = await fixer.fixInvoice(doc, mode: AiFixMode.fullImage);

      expect(requests.length, 1);
      expect(requests.single.$1.toString(), 'https://api.openai.com/v1/chat/completions');
      expect(requests.single.$2['Authorization'], 'Bearer sk-test-123');
      expect(jsonEncode(requests.single.$3), contains('data:image/jpeg;base64,'));
      expect(fixed.invoiceNo, 'AB-12345678');
      expect(fixed.total, '250');
      expect(fixed.recognitionSource, 'ai');
    });

    test('autoTextThenImage stops after text when required fields are filled, and falls back to image when missing', () async {
      var callCount = 0;
      final fixer = ByokAiInvoiceFixer(
        configProvider: () => const AiProviderConfig(
          provider: AiProvider.gemini,
          geminiApiKey: 'AIza-auto',
        ),
        schemaProvider: FieldSchema.defaults,
        dateFormatProvider: () => InvoiceDateFormat.isoDash,
        httpPost: (uri, {required headers, required body}) async {
          callCount++;
          final hasImage = jsonEncode(body).contains('inline_data');
          if (!hasImage) {
            // Text pass misses required total
            return AiHttpResponse(
              statusCode: 200,
              body: jsonEncode({
                'candidates': [
                  {
                    'content': {
                      'parts': [
                        {
                          'text': jsonEncode({
                            'invoiceNo': 'CD-88887777',
                            'total': '',
                          }),
                        },
                      ],
                    },
                  },
                ],
              }),
            );
          }
          // Image fallback supplies total
          return AiHttpResponse(
            statusCode: 200,
            body: jsonEncode({
              'candidates': [
                {
                  'content': {
                    'parts': [
                      {
                        'text': jsonEncode({
                          'invoiceNo': 'CD-88887777',
                          'total': '580',
                        }),
                      },
                    ],
                  },
                },
              ],
            }),
          );
        },
      );

      final doc = InvoiceDocument(
        id: 'doc-3',
        date: '',
        invoiceNo: '',
        sellerName: '',
        total: '',
        imageBytes: Uint8List.fromList([1, 2, 3, 4]),
        rawOcrBlocks: const [
          OcrOverlayBox(
            text: 'CD-88887777',
            left: 0,
            top: 0,
            width: 0.5,
            height: 0.1,
          ),
        ],
      );

      final fixed = await fixer.fixInvoice(
        doc,
        mode: AiFixMode.autoTextThenImage,
      );

      expect(callCount, 2);
      expect(fixed.invoiceNo, 'CD-88887777');
      expect(fixed.total, '580');
    });

    test('throws clear AiRecognitionException when API key is missing and testConnection validates 401', () async {
      final unconfigured = ByokAiInvoiceFixer(
        configProvider: () => const AiProviderConfig(),
        schemaProvider: FieldSchema.defaults,
        dateFormatProvider: () => InvoiceDateFormat.isoDash,
      );
      expect(
        () => unconfigured.testConnection(),
        throwsA(isA<AiRecognitionException>()),
      );

      final unauthorized = ByokAiInvoiceFixer(
        configProvider: () => const AiProviderConfig(
          provider: AiProvider.openai,
          openaiApiKey: 'sk-bad',
        ),
        schemaProvider: FieldSchema.defaults,
        dateFormatProvider: () => InvoiceDateFormat.isoDash,
        httpPost: (_, {required headers, required body}) async =>
            const AiHttpResponse(
              statusCode: 401,
              body: '{"error":{"message":"Incorrect API key"}}',
            ),
      );
      expect(
        () => unauthorized.testConnection(),
        throwsA(
          isA<AiRecognitionException>().having(
            (e) => e.message,
            'message',
            contains('API Key 無效'),
          ),
        ),
      );
    });

    test('FileLocalSettingsStore persists and reloads AiProviderConfig', () async {
      final tmp = await Directory.systemTemp.createTemp('invox_ai_prefs_');
      addTearDown(() => tmp.delete(recursive: true));

      final store = FileLocalSettingsStore(
        rootDirectory: tmp,
        secretStore: FakeSecretStore(),
      );
      await store.savePreferences(
        AppPreferences(
          aiConfig: const AiProviderConfig(
            provider: AiProvider.openai,
            geminiApiKey: 'AIza-gem',
            geminiModel: 'gemini-2.5-pro',
            openaiApiKey: 'sk-oai',
            openaiModel: 'gpt-4o',
          ),
        ),
      );

      final loaded = await store.loadPreferences();
      expect(loaded.aiConfig.provider, AiProvider.openai);
      expect(loaded.aiConfig.geminiApiKey, 'AIza-gem');
      expect(loaded.aiConfig.geminiModel, 'gemini-2.5-pro');
      expect(loaded.aiConfig.openaiApiKey, 'sk-oai');
      expect(loaded.aiConfig.openaiModel, 'gpt-4o');
    });
  });
}
