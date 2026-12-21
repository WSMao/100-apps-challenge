import 'package:material_ui/material_ui.dart';

import '../../application/invox_app_controller.dart';
import '../../domain/models.dart';
import '../theme/invox_theme.dart';

class SettingsTabScreen extends StatelessWidget {
  const SettingsTabScreen({super.key, required this.controller});

  final InvoxAppController controller;

  Future<void> _openFieldSchemaEditor(BuildContext context) async {
    await showDialog<void>(
      context: context,
      builder: (ctx) => _FieldSchemaEditorDialog(controller: controller),
    );
  }

  @override
  Widget build(BuildContext context) {
    final enabledCount = controller.fieldSchema.enabledFields.length;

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
              // Card 1: Google 帳號 (strictly no extra subtitle, no pairing item)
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
              // Card 2: 欄位範本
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
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          '欄位範本',
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            color: InvoxTheme.inkPrimary,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          '已啟用 $enabledCount 個欄位',
                          style: const TextStyle(
                            fontSize: 11,
                            color: InvoxTheme.inkSecondary,
                          ),
                        ),
                      ],
                    ),
                    OutlinedButton(
                      key: const Key('settings-edit-schema-btn'),
                      onPressed: () => _openFieldSchemaEditor(context),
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
                      child: const Text('編輯', style: TextStyle(fontSize: 12)),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 10),

              // Card 3: 5% 反推 & PDF 頁眉開關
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
                child: Column(
                  children: [
                    _PreferenceCheckboxRow(
                      checkboxKey: const Key('settings-tax-reverse-checkbox'),
                      title: '5% 反推',
                      subtitle: '無未稅／稅額時自動計算',
                      value: controller.taxReverseEnabled,
                      onChanged: (val) =>
                          controller.toggleTaxReverse(val ?? false),
                    ),
                    const Divider(height: 20, color: InvoxTheme.border),
                    _PreferenceCheckboxRow(
                      checkboxKey: const Key('settings-pdf-header-checkbox'),
                      title: 'PDF 頁眉開關',
                      subtitle: '每頁頂部印出辨識摘要行',
                      value: controller.pdfHeaderEnabled,
                      onChanged: (val) =>
                          controller.togglePdfHeader(val ?? true),
                    ),
                    const Divider(height: 20, color: InvoxTheme.border),
                    _DateFormatPreferenceRow(
                      value: controller.dateFormat,
                      onChanged: (fmt) => controller.setDateFormat(fmt),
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

class _DateFormatPreferenceRow extends StatelessWidget {
  const _DateFormatPreferenceRow({
    required this.value,
    required this.onChanged,
  });

  final InvoiceDateFormat value;
  final ValueChanged<InvoiceDateFormat> onChanged;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                '日期格式',
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: InvoxTheme.inkPrimary,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                '範例：${value.example}',
                style: const TextStyle(
                  fontSize: 11,
                  color: InvoxTheme.inkSecondary,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(width: 8),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
          decoration: BoxDecoration(
            color: InvoxTheme.background,
            borderRadius: BorderRadius.circular(8),
            border: Border.all(color: InvoxTheme.border),
          ),
          child: DropdownButtonHideUnderline(
            child: DropdownButton<InvoiceDateFormat>(
              key: const Key('settings-date-format-dropdown'),
              value: value,
              isDense: true,
              style: const TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: InvoxTheme.inkPrimary,
              ),
              items: [
                for (final fmt in InvoiceDateFormat.values)
                  DropdownMenuItem<InvoiceDateFormat>(
                    value: fmt,
                    child: Text('${fmt.patternLabel} (${fmt.example})'),
                  ),
              ],
              onChanged: (next) {
                if (next != null) {
                  onChanged(next);
                }
              },
            ),
          ),
        ),
      ],
    );
  }
}

class _PreferenceCheckboxRow extends StatelessWidget {
  const _PreferenceCheckboxRow({
    required this.checkboxKey,
    required this.title,
    required this.subtitle,
    required this.value,
    required this.onChanged,
  });

  final Key checkboxKey;
  final String title;
  final String subtitle;
  final bool value;
  final ValueChanged<bool?> onChanged;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: () => onChanged(!value),
      borderRadius: BorderRadius.circular(8),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: InvoxTheme.inkPrimary,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  subtitle,
                  style: const TextStyle(
                    fontSize: 11,
                    color: InvoxTheme.inkSecondary,
                  ),
                ),
              ],
            ),
          ),
          Checkbox(
            key: checkboxKey,
            value: value,
            onChanged: onChanged,
            activeColor: InvoxTheme.inkPrimary,
            materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
          ),
        ],
      ),
    );
  }
}

class _FieldSchemaEditorDialog extends StatefulWidget {
  const _FieldSchemaEditorDialog({required this.controller});

  final InvoxAppController controller;

  @override
  State<_FieldSchemaEditorDialog> createState() =>
      _FieldSchemaEditorDialogState();
}

class _FieldSchemaEditorDialogState extends State<_FieldSchemaEditorDialog> {
  final TextEditingController _labelController = TextEditingController();
  final TextEditingController _defaultValueController = TextEditingController();

  @override
  void dispose() {
    _labelController.dispose();
    _defaultValueController.dispose();
    super.dispose();
  }

  Future<void> _addCustomField() async {
    final label = _labelController.text.trim();
    if (label.isEmpty) return;
    await widget.controller.addCustomField(
      label: label,
      defaultValue: _defaultValueController.text,
    );
    _labelController.clear();
    _defaultValueController.clear();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: widget.controller,
      builder: (context, _) {
        final fields = widget.controller.fieldSchema.fields;
        return Dialog(
          backgroundColor: InvoxTheme.surface,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
          ),
          insetPadding: const EdgeInsets.symmetric(
            horizontal: 16,
            vertical: 24,
          ),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 420, maxHeight: 560),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text(
                        '欄位範本設定',
                        style: TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                          color: InvoxTheme.inkPrimary,
                        ),
                      ),
                      IconButton(
                        onPressed: () => Navigator.of(context).pop(),
                        icon: const Icon(
                          Icons.close,
                          size: 18,
                          color: InvoxTheme.inkSecondary,
                        ),
                        padding: EdgeInsets.zero,
                        constraints: const BoxConstraints(),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  const Divider(height: 1, color: InvoxTheme.border),
                  // Fixed sticky column header (does not scroll with the list)
                  Container(
                    key: const Key('field-schema-header-row'),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 8,
                    ),
                    decoration: const BoxDecoration(
                      color: InvoxTheme.surface,
                      border: Border(
                        bottom: BorderSide(color: InvoxTheme.border),
                      ),
                    ),
                    child: const Row(
                      children: [
                        SizedBox(width: 26),
                        Expanded(
                          child: Text(
                            '欄位名稱',
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w700,
                              color: InvoxTheme.inkSecondary,
                            ),
                          ),
                        ),
                        SizedBox(
                          width: 56,
                          child: Center(
                            child: Text(
                              '必要欄位',
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w700,
                                color: InvoxTheme.inkSecondary,
                              ),
                            ),
                          ),
                        ),
                        SizedBox(
                          width: 44,
                          child: Center(
                            child: Text(
                              '啟用',
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w700,
                                color: InvoxTheme.inkSecondary,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 6),
                  Expanded(
                    child: ReorderableListView.builder(
                      buildDefaultDragHandles: false,
                      itemCount: fields.length,
                      onReorderItem: (oldIdx, newIdx) =>
                          widget.controller.reorderFields(
                            oldIdx,
                            newIdx > oldIdx ? newIdx + 1 : newIdx,
                          ),
                      itemBuilder: (context, index) {
                        final field = fields[index];
                        return Container(
                          key: ValueKey(field.key),
                          margin: const EdgeInsets.only(bottom: 6),
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color: InvoxTheme.background,
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(color: InvoxTheme.border),
                          ),
                          child: Row(
                            children: [
                              ReorderableDragStartListener(
                                index: index,
                                child: const Padding(
                                  padding: EdgeInsets.only(right: 8),
                                  child: Icon(
                                    Icons.drag_handle,
                                    size: 18,
                                    color: InvoxTheme.inkMuted,
                                  ),
                                ),
                              ),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      field.label,
                                      style: const TextStyle(
                                        fontSize: 12,
                                        fontWeight: FontWeight.w500,
                                        color: InvoxTheme.inkPrimary,
                                      ),
                                    ),
                                    if (field.isCustom &&
                                        field.defaultValue != null)
                                      Text(
                                        '預設值：${field.defaultValue}',
                                        style: const TextStyle(
                                          fontSize: 10,
                                          color: InvoxTheme.inkSecondary,
                                        ),
                                      ),
                                  ],
                                ),
                              ),
                              if (field.isCustom)
                                IconButton(
                                  key: Key('delete-custom-field-${field.key}'),
                                  onPressed: () => widget.controller
                                      .removeCustomField(field.key),
                                  icon: const Icon(
                                    Icons.delete_outline,
                                    size: 16,
                                    color: InvoxTheme.inkSecondary,
                                  ),
                                  padding: EdgeInsets.zero,
                                  constraints: const BoxConstraints(
                                    minWidth: 28,
                                    minHeight: 28,
                                  ),
                                ),
                              SizedBox(
                                width: 56,
                                child: Center(
                                  child: Checkbox(
                                    key: Key(
                                      'field-required-checkbox-${field.key}',
                                    ),
                                    value: field.required && field.enabled,
                                    activeColor: const Color(0xFFEA580C),
                                    materialTapTargetSize:
                                        MaterialTapTargetSize.shrinkWrap,
                                    onChanged: field.enabled
                                        ? (val) => widget.controller
                                              .toggleFieldRequired(
                                                field.key,
                                                val ?? false,
                                              )
                                        : null,
                                  ),
                                ),
                              ),
                              SizedBox(
                                width: 44,
                                child: Center(
                                  child: Checkbox(
                                    key: Key('field-checkbox-${field.key}'),
                                    value: field.enabled,
                                    activeColor: InvoxTheme.inkPrimary,
                                    materialTapTargetSize:
                                        MaterialTapTargetSize.shrinkWrap,
                                    onChanged: (val) => widget.controller
                                        .toggleFieldEnabled(
                                          field.key,
                                          val ?? false,
                                        ),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        );
                      },
                    ),
                  ),
                  const SizedBox(height: 8),
                  const Divider(height: 1, color: InvoxTheme.border),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          key: const Key('custom-field-label-input'),
                          controller: _labelController,
                          style: const TextStyle(fontSize: 12),
                          decoration: InputDecoration(
                            isDense: true,
                            hintText: '新增自訂欄位（如：類別）',
                            hintStyle: const TextStyle(
                              fontSize: 11,
                              color: InvoxTheme.inkMuted,
                            ),
                            contentPadding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 8,
                            ),
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(8),
                              borderSide: const BorderSide(
                                color: InvoxTheme.border,
                              ),
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: TextField(
                          key: const Key('custom-field-default-input'),
                          controller: _defaultValueController,
                          style: const TextStyle(fontSize: 12),
                          decoration: InputDecoration(
                            isDense: true,
                            hintText: '固定預設值（選填）',
                            hintStyle: const TextStyle(
                              fontSize: 11,
                              color: InvoxTheme.inkMuted,
                            ),
                            contentPadding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 8,
                            ),
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(8),
                              borderSide: const BorderSide(
                                color: InvoxTheme.border,
                              ),
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 6),
                      OutlinedButton(
                        key: const Key('add-custom-field-btn'),
                        onPressed: _addCustomField,
                        style: OutlinedButton.styleFrom(
                          foregroundColor: InvoxTheme.inkPrimary,
                          side: const BorderSide(color: InvoxTheme.border),
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 8,
                          ),
                          minimumSize: Size.zero,
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(8),
                          ),
                        ),
                        child: const Text('新增', style: TextStyle(fontSize: 12)),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}
