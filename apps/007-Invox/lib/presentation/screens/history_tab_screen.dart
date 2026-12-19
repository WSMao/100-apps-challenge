import 'package:material_ui/material_ui.dart';

import '../../application/invox_app_controller.dart';
import '../theme/invox_theme.dart';

class HistoryTabScreen extends StatelessWidget {
  const HistoryTabScreen({super.key, required this.controller});

  final InvoxAppController controller;

  @override
  Widget build(BuildContext context) {
    final batches = controller.historyBatches;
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
            '歷史作業批次',
            style: TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w700,
              color: InvoxTheme.inkPrimary,
            ),
          ),
        ),
        Expanded(
          child: batches.isEmpty
              ? const Center(
                  child: Text(
                    '尚無歷史作業批次',
                    style: TextStyle(
                      fontSize: 13,
                      color: InvoxTheme.inkMuted,
                    ),
                  ),
                )
              : ListView.separated(
                  padding: const EdgeInsets.all(12),
                  itemCount: batches.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 10),
                  itemBuilder: (context, index) {
                    final b = batches[index];
                    return Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: InvoxTheme.surface,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: InvoxTheme.border),
                      ),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            b.name,
                            style: const TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w700,
                              color: InvoxTheme.inkPrimary,
                            ),
                          ),
                          Text(
                            '共 ${b.documents.length} 張',
                            style: const TextStyle(
                              fontSize: 12,
                              color: InvoxTheme.inkSecondary,
                            ),
                          ),
                        ],
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}
