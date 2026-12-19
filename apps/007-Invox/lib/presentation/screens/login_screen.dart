import 'package:material_ui/material_ui.dart';

import '../../application/invox_app_controller.dart';
import '../theme/invox_theme.dart';

class LoginScreen extends StatelessWidget {
  const LoginScreen({super.key, required this.controller});

  final InvoxAppController controller;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: InvoxTheme.surface,
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 32),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Padding(
                padding: const EdgeInsets.only(top: 56),
                child: Column(
                  children: [
                    Container(
                      width: 56,
                      height: 56,
                      decoration: BoxDecoration(
                        color: InvoxTheme.inkPrimary,
                        borderRadius: BorderRadius.circular(16),
                      ),
                      alignment: Alignment.center,
                      child: const Text(
                        'IX',
                        style: TextStyle(
                          color: InvoxTheme.surface,
                          fontSize: 20,
                          fontWeight: FontWeight.w700,
                          letterSpacing: -0.5,
                        ),
                      ),
                    ),
                    const SizedBox(height: 16),
                    const Text(
                      'Invox',
                      style: TextStyle(
                        color: InvoxTheme.inkPrimary,
                        fontSize: 22,
                        fontWeight: FontWeight.w700,
                        letterSpacing: -0.4,
                      ),
                    ),
                    const SizedBox(height: 8),
                    const Text(
                      '極簡商務發票掃描與即時建表工具。\n登入 Google 帳號以安全同步至你的專屬試算表。',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        color: InvoxTheme.inkSecondary,
                        fontSize: 13,
                        height: 1.5,
                      ),
                    ),
                  ],
                ),
              ),
              Column(
                children: [
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton.icon(
                      key: const Key('google-sign-in-btn'),
                      onPressed: controller.isSigningIn
                          ? null
                          : () => controller.signInWithGoogle(),
                      style: OutlinedButton.styleFrom(
                        backgroundColor: InvoxTheme.surface,
                        foregroundColor: InvoxTheme.inkPrimary,
                        side: const BorderSide(color: Color(0xFFCBD5E1)),
                        padding: const EdgeInsets.symmetric(vertical: 14),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                      ),
                      icon: const Icon(Icons.account_circle_outlined, size: 20),
                      label: const Text(
                        '使用 Google 帳號登入',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  const Text(
                    '僅申請非敏感 drive.file 權限 · 不存取其他雲端檔案',
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      color: InvoxTheme.inkMuted,
                      fontSize: 11,
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
