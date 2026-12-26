# ParaWorld USL for Visual Studio Code

Language support for ParaWorld's script language USL (`.usl`): the game scripts and mods like MIRAGE.

## Features

| | |
|---|---|
| **Syntax highlighting** | keywords, types, `m_` members, `p_` parameters, constants, numbers (`1.0f`, `010b`, `0FFh`), strings with `%1` |
| **Completion (IntelliSense)** | locals, parameters, members of the class and its bases, after `.` / `^.` the members of the expression's type (script classes, engine classes, `int`, `string`, `vec3`, arrays …), types after `var` / `new` / `cast<`, keywords, snippets |
| **Hover** | declaration of variables, members, procedures (all overloads) and engine members, with the `//` comment above a declaration; the AI engine classes with their real parameter names and a description (see *AI engine functions*); the 513 int constants of the engine classes with their value and a description (`data/engine_constants.json`) |
| **Signature help** | parameters of script procedures and engine methods while typing a call |
| **Go to definition / Find references** | classes, members, procedures, locals, across the workspace |
| **Rename** | `F2` or `Ctrl+R Ctrl+R` (as in Visual Studio): classes, members, procedures (with their overrides and overloads), parameters and local variables, in every workspace file. See below. |
| **Outline / workspace symbols** | classes, procedures, members (`Ctrl+Shift+O`, `Ctrl+T`) |
| **Mod load order** | reads `Data/Info/*.info` and the script lists (`Game.ini`, `Server.ini`, `Ai.ini`, `Leveleditor.ini`) like the game, so each file is checked with exactly the files the game compiles with it. See below. |
| **Remove unused variables** | quick fix (`Ctrl+.`) for one variable or the whole file; command **USL: Remove unused variables in all files** |
| **Format** | `Shift+Alt+F` for the open file; command **USL: Format all .usl files**: indentation by block structure, no spaces at line ends |
| **Diagnostics** | see below; for open files while typing, for all files with the command **USL: Check all scripts in the workspace** |

### Diagnostics

**Errors**

- **Syntax:** missing `endif` / `endproc` / `;`, unbalanced brackets, bad literals.
- **Names and types:**
  - unknown names and types;
  - a member that a script class (or its bases) does not have;
  - duplicate declarations.
- **Calls:** a procedure or constructor called with the wrong number of arguments; arguments of the wrong type.
- **Types:**
  - assignment, initialization and `return` type mismatches (`int` ↔ `real` needs `.ToReal()` / `.ToInt()`);
  - conditions that are not `bool`;
  - operators used with the wrong types (`&&` on ints, `%` on reals, `string + int` without `.ToString()` …);
  - `^` on a non-pointer, `cast<>` of a non-pointer.
- **Other:**
  - assigning to a constant;
  - `return` without a value in a non-void procedure;
  - `break` / `continue` outside of a loop.

**Warnings**

- **Unused code:**
  - a local variable that is never used, or only assigned;
  - a procedure that is never called (not `export`, not an override);
  - a local used in its own initializer.
- **Dead code:**
  - code after `return` / `break` / `continue`, or after an `if` whose branches all return;
  - `if(false)`, a branch after `if(true)`, `while(true)` without `break`;
  - a non-void procedure that can reach `endproc` without returning.
- **Statements without effect:** `m_sName=="";` instead of `m_sName="";`.
- **Naming convention** (`usl.namingPrefixes`): a member, parameter or local whose name doesn't start with its prefix,
  e.g. `'fSpeed' should start with 'i' (local of type int)`. See below.
- **Loops that always end in their first pass:** every path of the body returns or breaks (no `continue`), e.g. a
  search loop with `else return` inside.
- **Accepted by the game but sloppy:** `;` missing after `endif` / `endproc`, `:` instead of `;`, `^..`.
- **Classes defined twice:** e.g. `GameCameraModule.usl` and `GameCameraModuleLE.usl`.

**Hints**

- A local that hides a variable of an outer block.
- `p.X` on a pointer (the scripts write `p^.X`).
- An engine member that is not in the catalog (see below).

### Rename

Put the cursor on a name and press `F2` (or `Ctrl+R Ctrl+R`; in `.usl` files this chord replaces VS Code's own `Ctrl+R`, "Open Recent"). VS Code shows every change before it is applied
(`Ctrl+Enter` in the rename box opens a preview).

- **What is renamed:** every use of that symbol in the workspace scripts.
  - A procedure is renamed together with the procedures of the same name that it overrides or that override it, and
    all its overloads.
  - A class is also renamed inside qualified names (`CMgr.CInner`), `new`, `cast<>` and `inherit`.
- **Refused, with a message:**
  - engine (exe) classes and members;
  - names declared in the game's own scripts (`usl.gameScriptFolders`);
  - a procedure that overrides one from the game's scripts, or that has the name of an engine method while its class
    derives from an engine class (the engine may call it by name, e.g. `OnTick`, `HandleEvent`);
  - a new name that is a keyword or type, or already a member of the class, its base or derived classes (a local
    must not hide a member either).
- **Not renamed:** names inside strings and comments, e.g. a class name in a log text, a save-file chunk name or a
  tech tree entry. Check those by hand with Find in Files.

### Naming convention

Every variable name starts with a **scope prefix**, then the **type letters**, in this order, then the name with a
capital letter (or a digit). Constants (`const`) are not checked. So `iMC` is correct (`i` + `MC`), while `i_j` and
`imc` are reported.

| Scope | Prefix |
|---|---|
| member | `m_` |
| static member / static local | `ms_` |
| parameter | `p_` |
| `ref` parameter | `p_r` (input) or `po_r` (output) |
| local variable | none |

| Type | Letters |
|---|---|
| `int` | `i` (loop counters may also start with `j`, `k`, `l`, `ij`, `ik`, `il`) |
| `real` | `f` |
| `bool` | `b` |
| `string` | `s` |
| `vec3`, `vec2` | `v` |
| `bitset` | `dw` |
| `char` | `c` |
| `Quat` | `q` |
| `mat4` | `m` |
| `SHWND`, `CHash…`, `…Handle` | `h` |
| `…Ptr` (e.g. `CAiNeedPtr`) | `px` |
| `CStringArray` | `as` |
| anything else (classes, structs, `procref`, `color`, `point`, …) | `x` |
| `array T` | `a` + letters of `T` |
| `^T` | `p` + letters of `T` |

Examples: `iCurAttacks`, `m_apxButtons` (member `array ^CButton`), `p_rxList` (`ref CObjList` parameter),
`po_rbFound` (`ref bool` output parameter), `m_pasNames` (member `^array string`).

`usl.namingPrefixes`: `warning` (default), `hint` or `off`.

## Setup

1. Install the `.vsix`: **Extensions** view → `…` → **Install from VSIX…**
2. Open your mod folder (e.g. `…\Data\MIRAGE`, the whole `…\Data` folder, or the MIRAGE repository).
3. Check the mods: command **USL: Select mods (load order)**. Default: `MIRAGE` if it exists. See *Mod load order*.
4. **Recommended** if the game's `Data\Base\Scripts` is not in the opened folder: tell the extension where it is. A mod only contains the files it changes; the
   other classes (e.g. `CWeatherMgr`, `CToolTip`) are in the game's folders:

   ```json
   "usl.gameScriptFolders": [
     "E:\\Paraworld\\Data\\Base\\Scripts",
     "E:\\Paraworld\\Data\\BoosterPack1\\Scripts"
   ]
   ```

   A mod file replaces the game file with the same path below `Scripts` (as in the game). Without this setting, names
   from those files are reported as unknown.

Files are opened as Windows-1252 (the game's encoding) with encoding guessing on, so UTF-8 files open correctly too.

### Mod load order

The game doesn't compile every `.usl` file it finds. It works like this:

1. The mods are in `Data/Info/*.info`: `id`, `requires`, `priority`, and `tryfilereplace` rules such as
   `*/data/base/* data/base/ data/MIRAGE/` (a file of `Data/Base` is taken from `Data/MIRAGE` if it exists there).
2. Each script set has a list of its files: `Scripts/Game/Game.ini`, `Scripts/Server/Server.ini`, `Scripts/Ai/Ai.ini`
   and `leveled/Scripts/Leveleditor.ini`. The lists themselves are replaced the same way (MIRAGE has its own).
3. Only the files in the list are compiled, each one from the active mod with the highest priority, or from the game.

The extension does the same (`usl.modLoadOrder`, on by default):

- It looks for a `Data/Info` folder in the opened folder, above it, or above `usl.gameScriptFolders`.
- The active mods are `usl.mods` (command **USL: Select mods (load order)** shows the `.info` files to pick from) plus
  the mods they require. Default: `MIRAGE` if it exists. **USL: Show the mod load order** shows the result.
- A file in a list is checked together with exactly the other files of that list. Example: in `Leveleditor.ini`,
  MIRAGE uses `GameCameraModuleLE.usl` instead of `GameCameraModule.usl`; both define `CGameCameraModule`, but they are
  never compiled together, so there is no duplicate-class warning. And `Data/MIRAGE/.../MultiCameraController.usl`
  finds `CSequenceCameraModule` in `Data/Base/.../SequenceCameraModule.usl`, because the game takes that file from
  Base.
- A file that no list contains, or that a mod replaces, gets a hint on its first class: *The game doesn't compile this
  file…* It is checked with the list of its folder plus itself.
- Files of a mod that is not active (e.g. `Paragames`) are checked with that mod's own load order, so they don't
  disturb the active mods and don't get errors from them.
- If no `Data/Info` is found, or `usl.modLoadOrder` is off, the rule below is used.

### Without a load order: which classes a file can see

The game compiles separate script sets. The extension uses the folder:

| Folder | Set | Engine classes |
|---|---|---|
| `Scripts/Game` | Game (client) | PWClient |
| `Scripts/Server` | Server | PWServer |
| `Scripts/Ai` | Ai | PWServer (AI) |
| `leveled/Scripts` | level editor (also sees `Scripts/Game`) | PWClient |

A class is only visible in its own set. `usl.scriptBranch` can force a set for files outside these folders.

## Settings

| Setting | Default | |
|---|---|---|
| `usl.gameScriptFolders` | `[]` | the game's script folders (see Setup) |
| `usl.modLoadOrder` | `true` | use `Data/Info/*.info` and the `.ini` script lists (see *Mod load order*) |
| `usl.mods` | `[]` | active mods by `.info` id, e.g. `["MIRAGE"]`; empty = `MIRAGE` if it exists |
| `usl.removeUnusedVariables.calls` | `keep` | `keep`: `var int i = Foo();` becomes `Foo();` · `remove`: the call goes too |
| `usl.format.alignMembers` | `true` | align the names of member declarations (see *Format*) |
| `usl.format.operatorSpaces` | `true` | a space before and after binary and assignment operators (see *Format*) |
| `usl.format.keywordSpaces` | `around` | spaces at `if (` `) then` `for (` `) cond (` `) iter (` `) do` …; `outside` / `off` |
| `usl.format.commaSpaces` | `true` | `F(a,b)` → `F(a, b)` in parameter lists, call arguments, vectors and colours, `var int i,iC` → `var int i, iC`, `F( {{0, 255, 0, 255}} )` |
| `usl.format.statementSpaces` | `true` | `var CGuid xGuid;xGuid.Generate();` → `var CGuid xGuid; xGuid.Generate();` |
| `usl.format.commentCode` | `true` | the Format rules also for commented-out code in `//` and `/* … */` comments |
| `usl.format.simplify.returnParens` | `true` | `return (x)` → `return x` |
| `usl.format.simplify.boolCompares` | `true` | `x == true` → `x`, `x == false` → `!x` |
| `usl.format.simplify.emptyStrings` | `true` | `s == ""` → `s.IsEmpty()`, `s = "";` → `s.Empty();` |
| `usl.format.simplify.emptyStringsInComments` | `true` | the same in commented-out code (string names / string functions only) |
| `usl.format.simplify.defaultInits` | `true` | `var string s = "";` → `var string s;` (also `int` 0, `real` 0.0, `bool` false, `^T` null, `CFourCC` ""; also in loops) |
| `usl.format.simplify.constructorDefaults` | `true` | lines like `m_iCount = 0;` / `m_pxActor = null;` at the start of a constructor are removed |
| `usl.format.simplify.emptyConstructors` | `true` | an empty `constructor()` / destructor of a class with a script base class is removed (not with an engine base, not if a base does something in its constructor / destructor) |
| `usl.format.innerSpaces` | `keep` | `keep`: only indentation and line ends change · `collapse`: also several spaces between code become one |
| `usl.typeChecks` | `true` | type errors |
| `usl.unusedVariables` | `true` | unused locals (and hidden variables) |
| `usl.nullCheckOnlyVariables` | `true` | locals that are only compared with `null` (see *Remove unused variables*) |
| `usl.unusedParameters` | `false` | unused parameters (hint) |
| `usl.deadCode` | `true` | unreachable code, unused procedures, constant conditions |
| `usl.namingPrefixes` | `warning` | naming convention check (see above) |
| `usl.unknownNativeMembers` | `hint` | `off` / `hint` / `warning` for engine members missing from the catalog |
| `usl.scriptBranch` | `auto` | force Game / Server / Ai / leveled |

## Remove unused variables

For a warning *Variable 'x' is never used* / *is assigned but never read*:

- **Quick fix** (`Ctrl+.` on the warning): *Remove unused variable 'x'*, or *Remove all unused variables in this file*.
- **Command USL: Remove unused variables in all files**: all `.usl` files of the active mods' folders (with a load
  order), otherwise of the opened folder. It asks first.

What is removed: the declaration (only that name, if one `var` declares several) and every statement that only
assigns to the variable (`x = …;`, `x += …;`, `++x;`). It repeats until nothing more is unused (removing `b` in
`var int b = a;` can make `a` unused).

An assignment used as a value is replaced by the value: `return iLevel=x;` becomes `return x;` (in USL an assignment
has the assigned value, like `return sInfo = "Lobby";` in `GameStateReporterGame.usl`).

**Only compared with null** (*Variable 'px' is only compared with null, its value is never used*; setting
`usl.nullCheckOnlyVariables`): the variable is read only in `px==null` / `px!=null`. The quick fix *Use the value of
'px' directly in the null check* puts the initial value into the check and removes the declaration:

```
var ^CAiPyramid pxPyr=m_pxSensor^.GetPyramid();      →      if(m_pxSensor^.GetPyramid()==null)then return false; endif;
if(pxPyr==null)then return false; endif;
```

Only when the check is the `if` right after the declaration and the variable is checked once and not assigned again
(otherwise the order of the calls could change); in other cases the warning stays and the code is left as it is.

Calls are kept by default: `var int i = Random.GetInt();` becomes `Random.GetInt();`. A call can change something
(here the random sequence, which matters for multiplayer sync), and the extension can't know which calls only read.
Set `usl.removeUnusedVariables.calls` to `remove` to drop them too.

Not removed (listed in **Output → USL Language Server**):

- a variable written in another way, e.g. passed to a `ref` parameter;
- a value that creates an object (`new`) or has a call inside an expression (`var bool b = x.Num() > 1;`) in `keep`
  mode;
- a call in the initial value of one name of a `var` with several names.

## Format

`Shift+Alt+F` (Format Document) on an open file, or the command **USL: Format all .usl files** (same folders as
above; it asks first):

- Each line is indented by its block depth (`class`, `proc`, `if … then`, `else`, `for … do`, `while … do`,
  `iterloop … do`, `switch`, `case … do`, `repeat … until`, `begin … end`), with tabs, or spaces if the editor is set
  to spaces. A line that continues an expression (inside brackets, or after `&&`, `+`, `,` …) keeps its extra indent.
- Spaces and tabs at the end of a line are removed; empty lines become really empty.
- Lines that start with a comment keep their indentation (commented-out code at column 0 stays there). Lines inside
  `/* … */` are not changed.
- **Member declarations are aligned** (`usl.format.alignMembers`, default on): `var` / `const` lines directly inside a
  class that follow each other without an empty line get their names in one column, at the first tab stop after the
  longest `var TYPE` part (spaces: one space after it). An empty line starts a new block.

  ```
  var ^CDesktop		m_pxDesktop;
  var ^CGameInfoWindow	m_pxGameInfoWindow;
  export var ^CList	m_pxPresetList;
  var bool		m_bCustomMap;
  ```

- **Spaces around operators** (`usl.format.operatorSpaces`, default on): binary and assignment operators get a space
  on each side where they touch their neighbour: `var int iTotalTargets=0` → `var int iTotalTargets = 0`,
  `if(m_pxList!=null && iIdx<iCnt)then` → `if(m_pxList != null && iIdx < iCnt)then`. The operators are found with the
  syntax tree, so unary `-1`, `!b`, `++i`, `^p`, `cast<…>` and `procref<…>` are never changed. Existing spaces, tabs
  and line breaks next to an operator are kept.
- **Spaces around block keywords** (`usl.format.keywordSpaces`, default `around`): `if(x)then` → `if (x) then`,
  `for(i = 0)cond(i < iC)iter(i++)do` → `for (i = 0) cond (i < iC) iter (i++) do`, also `elseif`, `while`, `until`,
  `switch`, `case` and `return (`. `outside`: only between `)` and the keyword after it (`if(x) then`). `off`: unchanged.
- **Spaces after commas** (`usl.format.commaSpaces`, default on): `proc void F(int a,int b)` → `proc void F(int a, int b)`,
  `F(1,2)` → `F(1, 2)`, `var int i,iC = 0;` → `var int i, iC = 0;`, a vector `{1.0,0.0,0.0}` → `{1.0, 0.0, 0.0}`, a colour
  `{{0,255,0,255}}` → `{{0, 255, 0, 255}}`. A vector or colour that is the first or last argument of a call gets a space
  to the parenthesis next to it: `SetColor({{0,255,0,255}})` → `SetColor( {{0, 255, 0, 255}} )`,
  `ShowObjNamesSetType(xTmp, true, {{0,255,0,255}})` → `ShowObjNamesSetType(xTmp, true, {{0, 255, 0, 255}} )`,
  `new CDropButton({0,0}, "File")` → `new CDropButton( {0, 0}, "File")`. Commas inside `[…]`, `procref<…>` and a comma
  at the end of a line are not changed.
- **Spaces between statements** (`usl.format.statementSpaces`, default on): `var CGuid xGuid;xGuid.Generate();` →
  `var CGuid xGuid; xGuid.Generate();`, `then x = 1;endif;` → `then x = 1; endif;`.
- **Commented-out code** (`usl.format.commentCode`, default on): a `//` comment, or a line of a `/* … */` comment, that
  holds code gets the same spacing
  rules (operators, block keywords, commas, statements) and, with the simplify settings, `return (x);`, comparisons with
  `true` / `false` and default initial values: `//if(x==false)then` → `//if (!x) then`. A comment counts as code when it
  ends in `;`, `then`, `do` or an `end…` keyword or starts with a statement keyword, and has no two words next to each
  other outside a declaration, so prose (`// TODO: fix this;`, `// see if(x) for more`) stays as it is. Old log markers
  `//L `, `//L //L `, `??`, `REMOVE ` and repeated `//` (`//\t\t//KLog...`) are skipped before the code. A note after the
  last `;` (`m_pxQuery=new CTrapQuery(this); RT#15528 init error`, `…; TODO`) is left alone and the code before it is
  formatted; an inline `/* */` inside the code (`a+b/*+2.0f*/;`) is kept. Code after a first part of the comment
  (`//\telse//if(a==b)then`) is formatted too. In a `/* … */` comment every line
  is looked at on its own (a statement over several lines is left alone). The indentation of comment lines is not changed.
- With `usl.format.innerSpaces = collapse`, several spaces / tabs between two parts of code become one space.
- **Simplify** (changes code, each with its own setting, all on by default):
  - `usl.format.simplify.returnParens`: `return (true);` → `return true;`;
  - `usl.format.simplify.boolCompares`: `x == true` / `x != false` → `x`, `x == false` / `x != true` → `!x`
    (`!(a < b)` when the operand is not a simple name or call), `!(x == false)` → `x`;
  - `usl.format.simplify.emptyStrings`: `s == ""` → `s.IsEmpty()`, `s != ""` → `!s.IsEmpty()`, the statement `s = "";` →
    `s.Empty();`. Only for `string` values (not `CFourCC` or unknown types);
  - `usl.format.simplify.emptyStringsInComments`: the same in commented-out code. A comment has no types, so only when
    the other side ends in a name with a string prefix (`sName`, `m_sName`, `p_rsText`, `asList[i]`) or a call of a
    function that returns `string` wherever it is declared;
  - `usl.format.simplify.defaultInits`: `var string s = "";` → `var string s;`, the same for `int` `0`, `real` `0.0` /
    `0.0f`, `bool` `false`, `bitset` `0b`, `vec2` / `vec3` / `vec4` with all `0`, `point` `{0,0}`, `rect` `{0,0,0,0}` and
    `color` `{{0,0,0,255}}`, pointers `= null` and `CFourCC` `""`. Also inside loops: PWClient's compiler creates a
    local where its declaration is (VM ops 0x6e value / 0x6f pointer / 0x70 array) and frees the block's locals at the
    end of each pass (op 0x72), so every pass starts with the default value again. Not for arrays or class types;
  - `usl.format.simplify.constructorDefaults`: at the start of a constructor, a line `m_sName = "";` / `m_iCount = 0;` /
    `m_fTime = 0.0;` / `m_bDone = false;` is removed when the member belongs to the same class, has no value in its
    declaration, is not assigned twice there and the line holds nothing else (no comment). Also pointer members
    (`m_pxActor = null;`), `CFourCC` members (`m_xType = "";`) and array members set to length 0 (`m_aiRSCounter = 0;`,
    arrays start with 0 entries); a negative number (`m_iOwner = -1;`) no longer ends the block;
  - `usl.format.simplify.emptyConstructors`: in a class with `inherit`, an empty `constructor()` (if it is the class's
    only constructor) and an empty destructor are removed: the base class's ones run anyway (no script calls a base
    constructor itself). Kept: constructors with parameters, with a statement or a comment; classes without `inherit`;
    classes whose direct base is an engine class (`inherit CWindow`, `inherit CGameObj`, …); and a constructor
    (destructor) when a script base class, or one of its script bases, has a constructor (destructor) with statements
    that stay after this Format.

  Nested cases are done in one step: `(sName == "") == false` → `!sName.IsEmpty()`. A file is only simplified if it
  still parses afterwards.
- A file whose block keywords don't match (e.g. a missing `endif`) is not changed; the message says the line.
- The layout part checks that no code token changes; formatting the same file again changes nothing.

Workspace commands change files that are not open **directly on disk**, in their encoding and with their line endings;
open files get the changes as unsaved edits. Use git to review or undo.

## AI engine functions

For the AI scripts (`Scripts/Ai`) the extension knows every engine class and function of the server's AI module
(62 classes, 900 functions) and the static `CAiInterface`, read from PWServer.exe (`data/ai_engine.json`):

- **Hover** on a call (`SetThinkWait(5+iType)`, `m_pxSensor^.ExecuteGamePlayCommand(…)`) shows the exact signature with
  the parameter names from the exe and what the function does.
- **Hover** on a script procedure that overrides an engine method (`proc void Think()` in a goal) shows what the engine
  does with it, e.g. when it calls `Think`.
- **Completion** after `.` / `^.` also lists the engine functions no script uses yet, with their signature.
- **Signature help** shows the parameter names.

Descriptions marked **(exe)** were read from the exe's code. The full list, with how the engine runs the AI (brain →
modules → goals → tasks, ThinkWait, timers), is in `docs/AI_ENGINE_FUNCTIONS.md`.

## How the engine classes are known

The engine (native) classes have no source code. The extension ships a catalog (`data/natives.json`). It was built from
two sources:

1. **The name tables in PWClient.exe and PWServer.exe:** every engine class, method and constant name. A name in
   these tables is never reported as unknown.
2. **How the MIRAGE scripts (and the game's own scripts) use each engine member:**
   - which class it is called on, static or not;
   - how many arguments, with which argument types;
   - the return type, taken from what the result is assigned to, compared with or returned as. With overloads, it is
     taken per argument count.

   4300+ members; 1600+ with a return type.

Because these types are inferred, the extension **never reports a type error that depends on an engine member's
inferred type**. They are still used for completion, hover and signature help. An engine member that the scripts never
use is unknown to the catalog: it is accepted if its name is in the exe tables, otherwise reported as a hint.

To rebuild the catalog from another script set:

```
npm install
npm run build
USL_LIB=<game>/Data/Base/Scripts node dist/gen-catalog.js <mod folder> data/natives.json
```

## Tested

**0.4.0** (MIRAGE `master` `6abc1c23`, with the game's Base scripts used for the tests):

- **Load order:** with a workspace of `Data` (`Base`, `MIRAGE`, `Paragames`, …) the reported
  `Unknown type 'CSequenceCameraModule'` and the `CGameCameraModule` duplicate are gone. MIRAGE: `Game.ini` 93 files,
  `Server.ini` 119, `Ai.ini` 94, `Leveleditor.ini` 104 (1 listed file, `debug/DbgMenuChPe.usl`, doesn't exist). Same
  result with the MIRAGE repository + `usl.gameScriptFolders`.
- **Remove unused variables (all files):** 983 variables in 194 files; errors before and after the same.
- **Format (all files):** 378 files, 0 skipped; code tokens unchanged; a second run changes nothing; encoding (bytes
  above 127) and line endings unchanged.

**Earlier versions:**

- **Parser:** all 383 `.usl` files of MIRAGE `master` `b320f9bb` and the 84 game files used for the test: 0 syntax
  errors; every `endproc` / `endclass` matched.
- **Checker on MIRAGE** (with the game scripts folder): 6 errors, all real:
  - `CKeyHandler.AddWindowKT` doesn't exist (4×);
  - the class `DbgMenuChPe` is not in any script (2×).
- **Warnings it finds in MIRAGE:** 1237 unused locals, 23 statements without effect (`==` instead of `=`), 6 blocks
  of unreachable code, 5 `if(false)`, 1 loop that ends in its first pass, and others.
- **Speed:** indexing 460 files takes about 1.5 s. Re-checking the 17,000-line `FightingObj.usl` after an edit takes
  about 150 ms.

