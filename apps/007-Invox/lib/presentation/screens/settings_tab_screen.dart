import 'package:material_ui/material_ui.dart';

import '../../application/invox_app_controller.dart';
import '../theme/invox_theme.dart';

class SettingsTabScreen extends StatelessWidget {
  const SettingsTabScreen({super.key, required this.controller});

  final InvoxAppController controller;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          decoration: const BoxDecoration(
            color: InvoxTheme.surface,
            border: Border(bottom: BorderSide(color: InvoxTheme.border)),
          ),
          child: const Text(
            '設定',
            style: TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w700,
              color: InvoxTheme.inkPrimary,
            ),
          ),
        ),
        Expanded(
          child: ListView(
            padding: const EdgeInsets.all(12),
            children: [
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 10,
                ),
                decoration: BoxDecoration(
                  color: InvoxTheme.surface,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: InvoxTheme.border),
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text(
                      'Google 帳號',
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: InvoxTheme.inkPrimary,
                      ),
                    ),
                    OutlinedButton(
                      key: const Key('settings-sign-out-btn'),
                      onPressed: () => controller.signOut(),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: InvoxTheme.inkPrimary,
                        side: const BorderSide(color: InvoxTheme.border),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 6,
                        ),
                        minimumSize: Size.zero,
                        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(8),
                        ),
                      ),
                      child: const Text('登出', style: TextStyle(fontSize: 12)),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 10,
                ),
                decoration: BoxDecoration(
                  color: InvoxTheme.surface,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: InvoxTheme.border),
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'PDF 頁眉開關',
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            color: InvoxTheme.inkPrimary,
                          ),
                        ),
                        SizedBox(height: 2),
                        Text(
                          '每頁頂部印出辨識摘要行',
                          style: TextStyle(
                            fontSize: 11,
                            color: InvoxTheme.inkSecondary,
                          ),
                        ),
                      ],
                    ),
                    Switch(
                      key: const Key('settings-pdf-header-switch'),
                      value: controller.pdfHeaderEnabled,
                      onChanged: controller.setPdfHeaderEnabled,
                      activeThumbColor: InvoxTheme.surface,
                      activeTrackColor: InvoxTheme.inkPrimary,
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
