# TDD 紀錄

以模組為切片：先寫該模組的行為測試跑到 Red，再實作到 Green。由 `scripts/tdd.sh` 直接擷取 vitest 輸出。

### RED `tests/scene.test.ts`（exit 1）

```
 FAIL  tests/scene.test.ts [ tests/scene.test.ts ]
Error: Cannot find module '../src/scene' imported from tests/scene.test.ts
 Test Files  1 failed (1)
```

### GREEN `tests/scene.test.ts`（exit 0）

```
 Test Files  1 passed (1)
      Tests  47 passed (47)
```

### RED `tests/core.test.ts`（exit 1）

```
 FAIL  tests/core.test.ts [ tests/core.test.ts ]
Error: Cannot find module '../src/core/section' imported from tests/core.test.ts
 Test Files  1 failed (1)
```

### GREEN `tests/core.test.ts`（exit 0）

```
 Test Files  1 passed (1)
      Tests  22 passed (22)
```

### RED `tests/app.test.ts`（exit 1）

```
 FAIL  tests/app.test.ts [ tests/app.test.ts ]
Error: Cannot find module '../src/store' imported from tests/app.test.ts
 Test Files  1 failed (1)
```

### GREEN `tests/app.test.ts`（exit 0）

```
 Test Files  1 passed (1)
      Tests  12 passed (12)
```
