import 'package:material_ui/material_ui.dart';

import '../../application/invox_app_controller.dart';
import '../../domain/models.dart';
import '../../services/share_service.dart';
import '../theme/invox_theme.dart';

Future<void> showPdfShareSheet(
  BuildContext context, {
  required InvoxAppController controller,
  required Batch batch,
}) async {
  final messenger = ScaffoldMessenger.of(context);
  final destination = await showModalBottomSheet<ShareDestination>(
    context: context,
    backgroundColor: Colors.transparent,
    builder: (ctx) {
      final headerStatus = controller.pdfHeaderEnabled ? '開啟' : '關閉';
      return SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(10, 0, 10, 10),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Container(
                decoration: BoxDecoration(
                  color: InvoxTheme.surface,
                  borderRadius: BorderRadius.circular(16),
                ),
                clipBehavior: Clip.antiAlias,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 12,
                      ),
                      child: Column(
                        children: [
                          Text(
                            '${batch.name}.pdf',
                            textAlign: TextAlign.center,
                            style: const TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w700,
                              color: InvoxTheme.inkPrimary,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            'A4 直式合併 PDF · 共 ${batch.documents.length} 張 · 頁眉摘要$headerStatus',
                            textAlign: TextAlign.center,
                            style: const TextStyle(
                              fontSize: 11,
                              color: InvoxTheme.inkSecondary,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const Divider(height: 1, color: InvoxTheme.border),
                    InkWell(
                      key: const Key('share-sheet-save-files-btn'),
                      onTap: () => Navigator.of(ctx).pop(ShareDestination.files),
                      child: const Padding(
                        padding: EdgeInsets.symmetric(vertical: 13),
                        child: Text(
                          '儲存到「檔案」…',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            color: InvoxTheme.inkPrimary,
                          ),
                        ),
                      ),
                    ),
                    const Divider(height: 1, color: InvoxTheme.border),
                    InkWell(
                      key: const Key('share-sheet-other-app-btn'),
                      onTap: () =>
                          Navigator.of(ctx).pop(ShareDestination.shareSheet),
                      child: const Padding(
                        padding: EdgeInsets.symmetric(vertical: 13),
                        child: Text(
                          '分享到其他裝置（AirDrop / App）',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            color: Color(0xFF2563EB),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 8),
              Material(
                color: InvoxTheme.surface,
                borderRadius: BorderRadius.circular(16),
                clipBehavior: Clip.antiAlias,
                child: InkWell(
                  key: const Key('share-sheet-cancel-btn'),
                  onTap: () => Navigator.of(ctx).pop(),
                  child: const Padding(
                    padding: EdgeInsets.symmetric(vertical: 13),
                    child: Text(
                      '取消',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w700,
                        color: InvoxTheme.inkPrimary,
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      );
    },
  );

  if (destination == null) return;

  await controller.exportBatchPdf(batch, destination: destination);
  final feedback = destination == ShareDestination.files
      ? '已開啟系統檔案選單：選擇儲存位置'
      : '已開啟 AirDrop / LINE / 郵件 分享選單';
  messenger
    ..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(
        content: Text(feedback, style: const TextStyle(fontSize: 12)),
        behavior: SnackBarBehavior.floating,
        backgroundColor: InvoxTheme.inkPrimary,
        duration: const Duration(seconds: 2),
      ),
    );
}
