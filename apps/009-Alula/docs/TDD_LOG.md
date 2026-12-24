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

### RED `tests/app.test.ts`（exit 1）

```
     × centres it over the origin with its lowest point on the floor 4ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
 FAIL  tests/app.test.ts > recentering an imported design > centres it over the origin with its lowest point on the floor
TypeError: recenter is not a function
 Test Files  1 failed (1)
      Tests  1 failed | 12 passed (13)
```

### GREEN `tests/app.test.ts`（exit 0）

```
 Test Files  1 passed (1)
      Tests  13 passed (13)
```

### RED `tests/app.test.ts`（exit 1）

```
   × recentering keeps free-standing casters above the floor 2ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
 FAIL  tests/app.test.ts > recentering keeps free-standing casters above the floor
AssertionError: expected 52 to be close to 102, received difference is 50, but expected 0.05
 Test Files  1 failed (1)
      Tests  1 failed | 13 passed (14)
```

### GREEN `tests/app.test.ts`（exit 0）

```
 Test Files  1 passed (1)
      Tests  14 passed (14)
```

### RED `tests/core.test.ts`（exit 1）

```
     × cuts both ends to the post faces 2ms
     × notes the cut angle in the cut list 2ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 2 ⎯⎯⎯⎯⎯⎯⎯
 FAIL  tests/core.test.ts > mitred braces > cuts both ends to the post faces
TypeError: endCuts is not a function
 FAIL  tests/core.test.ts > mitred braces > notes the cut angle in the cut list
AssertionError: expected undefined to be '兩端斜切 29.1°' // Object.is equality
 Test Files  1 failed (1)
      Tests  2 failed | 22 passed (24)
```

### GREEN `tests/core.test.ts`（exit 0）

```
 Test Files  1 passed (1)
      Tests  24 passed (24)
```

### RED `tests/app.test.ts`（exit 1）

```
   × tracks unsaved work, including work restored from autosave 4ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
 FAIL  tests/app.test.ts > tracks unsaved work, including work restored from autosave
AssertionError: expected undefined to be false // Object.is equality
 Test Files  1 failed (1)
      Tests  1 failed | 14 passed (15)
```

### GREEN `tests/app.test.ts`（exit 0）

```
 Test Files  1 passed (1)
      Tests  15 passed (15)
```

### RED `tests/scene.test.ts`（exit 1）

```
     × butts rails flush against each other instead of overlapping 2ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
 FAIL  tests/scene.test.ts > 40x80 orientation > butts rails flush against each other instead of overlapping
AssertionError: expected 20 to be close to +0, received difference is 20, but expected 0.05
 Test Files  1 failed (1)
      Tests  1 failed | 48 passed (49)
```

### GREEN `tests/scene.test.ts`（exit 0）

```
 Test Files  1 passed (1)
      Tests  49 passed (49)
```

### RED `tests/scene.test.ts`（exit 1）

```
     × are all counted in the BOM 16ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
 FAIL  tests/scene.test.ts > side-by-side connections declared in a .scene > are all counted in the BOM
AssertionError: expected 19 to be 35 // Object.is equality
 Test Files  1 failed (1)
      Tests  1 failed | 50 passed (51)
```

### GREEN `tests/scene.test.ts`（exit 0）

```
 Test Files  1 passed (1)
      Tests  51 passed (51)
```
