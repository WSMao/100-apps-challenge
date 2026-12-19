import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:invox/domain/recognition/recognition_models.dart';
import 'package:invox/services/native_scanner_bridge.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('ScannerFrame.fromMap', () {
    test('deserializes QR payloads, raw bytes, OCR blocks, and document quad', () {
      final rawMap = <Object?, Object?>{
        'qrPayloads': <Object?>['AB123456781150318'],
        'qrRawBytes': <Object?>[
          Uint8List.fromList([65, 66, 49, 50]),
        ],
        'ocrBlocks': <Object?>[
          <Object?, Object?>{
            'text': '統一超商股份有限公司',
            'confidence': 0.96,
            'left': 0.1,
            'top': 0.08,
            'width': 0.65,
            'height': 0.05,
          },
        ],
        'documentQuad': <Object?, Object?>{
          'topLeft': <Object?, Object?>{'x': 0.12, 'y': 0.10},
          'topRight': <Object?, Object?>{'x': 0.88, 'y': 0.11},
          'bottomRight': <Object?, Object?>{'x': 0.90, 'y': 0.92},
          'bottomLeft': <Object?, Object?>{'x': 0.10, 'y': 0.90},
        },
      };

      final frame = ScannerFrame.fromMap(rawMap);

      expect(frame.qrPayloads, ['AB123456781150318']);
      expect(frame.qrRawBytes, [
        [65, 66, 49, 50],
      ]);
      expect(frame.ocrBlocks, hasLength(1));
      expect(frame.ocrBlocks.first.text, '統一超商股份有限公司');
      expect(frame.ocrBlocks.first.confidence, closeTo(0.96, 0.0001));
      expect(
        frame.ocrBlocks.first.boundingBox,
        const NormalizedBoundingBox(
          left: 0.1,
          top: 0.08,
          width: 0.65,
          height: 0.05,
        ),
      );
      expect(frame.documentQuad, isNotNull);
      expect(frame.documentQuad!.topLeft, const NormalizedPoint(0.12, 0.10));
      expect(frame.documentQuad!.bottomRight, const NormalizedPoint(0.90, 0.92));
    });
  });

  group('MethodChannelNativeScannerBridge', () {
    const methodChannelName = 'com.invox.scanner/methods.test';
    const eventChannelName = 'com.invox.scanner/frames.test';
    late MethodChannel methodChannel;
    late EventChannel eventChannel;
    late MethodChannelNativeScannerBridge bridge;
    final recordedMethods = <String>[];

    setUp(() {
      recordedMethods.clear();
      methodChannel = const MethodChannel(methodChannelName);
      eventChannel = const EventChannel(eventChannelName);
      bridge = MethodChannelNativeScannerBridge(
        methodChannel: methodChannel,
        eventChannel: eventChannel,
      );

      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(methodChannel, (call) async {
        recordedMethods.add(call.method);
        if (call.method == 'captureFlattenedJpeg') {
          return Uint8List.fromList([0xFF, 0xD8, 0xFF, 0xD9]);
        }
        return null;
      });
    });

    tearDown(() {
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(methodChannel, null);
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockStreamHandler(eventChannel, null);
    });

    test('forwards start, captureFlattenedJpeg, and stop over MethodChannel', () async {
      await bridge.start();
      final jpeg = await bridge.captureFlattenedJpeg();
      await bridge.stop();

      expect(recordedMethods, ['start', 'captureFlattenedJpeg', 'stop']);
      expect(jpeg, Uint8List.fromList([0xFF, 0xD8, 0xFF, 0xD9]));
    });

    test('streams decoded ScannerFrame events from EventChannel', () async {
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockStreamHandler(
        eventChannel,
        MockStreamHandler.inline(
          onListen: (arguments, events) {
            events.success(<String, Object?>{
              'qrPayloads': ['AB12345678'],
              'ocrBlocks': [
                {
                  'text': '總計 185',
                  'left': 0.5,
                  'top': 0.4,
                  'width': 0.3,
                  'height': 0.06,
                },
              ],
            });
            events.endOfStream();
          },
        ),
      );

      final frames = await bridge.frames().toList();

      expect(frames, hasLength(1));
      expect(frames.first.qrPayloads, ['AB12345678']);
      expect(frames.first.ocrBlocks.single.text, '總計 185');
    });
  });
}
