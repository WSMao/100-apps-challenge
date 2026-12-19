import 'package:material_ui/material_ui.dart';

import 'application/invox_app_controller.dart';
import 'domain/ports.dart';
import 'presentation/invox_app.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final controller = InvoxAppController(
    authClient: LocalDemoGoogleAuthClient(),
    batchStore: InMemoryBatchStore(),
  );
  await controller.initialize();
  runApp(InvoxApp(controller: controller));
}
