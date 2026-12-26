# Changelog

## 0.11.0 (2026-12-26)

- **`usl.format.commaSpaces`**: commas in every vector and colour get a space (`{0,0}` → `{0, 0}`), and a vector or
  colour that is the first or last argument of a call gets a space to the parenthesis next to it:
  `SetCurColor({{255,0,0,255}})` → `SetCurColor( {{255, 0, 0, 255}} )`,
  `ShowObjNamesSetType(xTmp, true, {{0,255,0,255}})` → `ShowObjNamesSetType(xTmp, true, {{0, 255, 0, 255}} )`,
  `new CDropButton({0,0}, "File")` → `new CDropButton( {0, 0}, "File")`.
- **`usl.format.commentCode`**, after a scan of all comments in MIRAGE and Paragames: `??` and `REMOVE ` markers are
  skipped; a note after the last `;` (`RT#15528 …`, `TODO`, `for future unitacks.txt use`) no longer stops the line from
  being formatted; an inline `/* */` inside commented code (`a+b/*+2.0f*/;`) no longer cuts the line; code after a first
  part of the comment (`//\telse//if(a==b)then`) is formatted. The remaining unformatted comment lines are prose,
  settings lists (`gfxComp_Water=6`), .srf text and code without a `;` (`CTimerWnd.WIDTH = 60`).
- **`usl.format.simplify.emptyConstructors`**: empty constructors / destructors are now kept in classes whose direct base
  is an engine class, and when a script base class (or one of its script bases) has a constructor / destructor with
  statements. On the pre-formatting tree (`46c07d79`) this removes 78 instead of about 610.
- **`usl.format.simplify.constructorDefaults`**: also removes `m_aiX = 0;` for array members at the start of a constructor
  (arrays start with 0 entries; 12 lines in today's master).
- Checked on master `09102b4d` (411 + 5 Paragames files) and on `46c07d79`: no new parse / type errors, a second Format
  changes nothing, no file skipped.

## 0.10.0 (2026-12-25)

- **`usl.format.commentCode`** now also formats commented-out code in **`/* … */` comments**, line by line (the
  `/*` / `*/` lines and statements spread over several lines are left alone), with all Format and simplify rules.
- **Commented-out log lines**: the old markers `//L `, `//L //L `, `//L<tab>` and repeated `//` (`//\t\t//KLog...`)
  are skipped, so `//L KLog.LogSpam("RoStTmp","Found "+iC.ToString())` is formatted like other commented-out code.
- **`usl.format.commaSpaces`**: commas in a colour `{{r,g,b,a}}` get a space, and a colour argument gets spaces inside
  the parentheses: `m_pxGreen^.SetColor({{0,255,0,255}});` → `m_pxGreen^.SetColor( {{0, 255, 0, 255}} );`. Vectors
  `{0.0,0.0,0.0}` are unchanged.
- Checked on `usl_formatting` `aed4cd35` (411 files): no new parse / type errors, a second Format changes nothing.

## 0.9.0 (2026-12-20)

- **Default values checked in PWClient.exe:** a local is created where its declaration is (VM op 0x6e value, 0x6f
  pointer, 0x70 array) and the block's locals are freed at its end (op 0x72); op 0x6e stops with the VM error
  "internal" if the slot is still in use. So a declaration in a loop starts with the default value on every pass.
  `^T` starts as `null`, an array with 0 entries, `CFourCC` with code 0 (`AsString()` = `""`).
- **`usl.format.simplify.defaultInits`** now also inside loops, for pointers (`= null`) and `CFourCC` (`= ""`).
- **`usl.format.simplify.constructorDefaults`**: also `m_pxX = null;` and `m_xType = "";` (`CFourCC`); a negative number
  (`m_iOwner = -1;`) no longer ends the block of literal assignments.
- **`usl.format.simplify.emptyConstructors`** (new): an empty `constructor()` (the only one) and an empty destructor of a
  class with `inherit` are removed.
- **`usl.format.commaSpaces`**: also `var int i,iC = 0;` → `var int i, iC = 0;` (not inside `procref<…>`).
- **`usl.format.statementSpaces`** (new): `var CGuid xGuid;xGuid.Generate();` → `var CGuid xGuid; xGuid.Generate();`.
- **`usl.format.commentCode`** (new): the Format rules also for commented-out code in `//` comments.
- **Hover** on the name in a declaration shows the default value (and whether the initializer is the same).
- On `usl_formatting` `1d462757` (411 files incl. `leveled`): 281 initial values, 55 constructor lines, 609 empty
  constructors / destructors (155 / 454), 71 simplifications in comments, spacing in 342 files; checker output
  unchanged, a second Format changes nothing.

## 0.8.0 (2026-12-16)

- **Default values of more types** (`usl.format.simplify.defaultInits` / `constructorDefaults`): `bitset` `0b`,
  `vec2` / `vec3` / `vec4` with all `0` (`{0.0,0.0,0.0}`), `point` `{0,0}`, `rect` `{0,0,0,0}`, `color` `{{0,0,0,255}}`.
- **Empty strings in commented-out code** (`usl.format.simplify.emptyStringsInComments`): `//if(sName=="")` →
  `//if(sName.IsEmpty())`, `/* sTmp=""; */` → `/* sTmp.Empty(); */`. Without types, only for string-prefixed names and
  functions that return `string` everywhere.
- **More empty strings in code:** elements of `CAiObjWrapList` (`m_xFighters[i].GetAttribValue("x") == ""`) are typed
  as `CAiObjWrap` now (op_Index of the AI binding table).
- **`iterloop (`**: a space between `iterloop` and its parenthesis (`usl.format.keywordSpaces`).
- **Engine constants:** hover and completion show the value and a description for all 513 int constants of the engine
  classes (`CSubscriptionMgr.CT_ObjAttribs`, `CInputController.MT_MouseMove` …), also those the scripts never use.
- On MIRAGE `085cdaa4`: 1260 initial values (53 more), 221 constructor lines (13 more), 8 empty strings in code (4 more),
  39 in comments; no new errors, a second Format changes nothing.

## 0.7.0 (2026-12-13)

- **Spaces after commas** (`usl.format.commaSpaces`): `proc void F(int a,int b)` becomes `proc void F(int a, int b)`,
  `F(1,2)` becomes `F(1, 2)`. Only commas directly inside parentheses and followed by code on the same line.
- **Default initial values removed** (`usl.format.simplify.defaultInits`): `var string s = "";`, `var int i = 0;`,
  `var real f = 0.0;`, `var bool b = false;` lose the value. Not inside loops.
- **Constructor defaults removed** (`usl.format.simplify.constructorDefaults`): the lines at the start of a constructor
  that give a `string` / `int` / `real` / `bool` member of the class its default value.
- **More empty strings:** `== ""`, `!= ""` and `= ""` are also rewritten when the string comes from an engine function the
  scripts use only a few times (`GetAttrib(...)`, `GetDedicatedAutoConnect()`), and for array elements (`asQuote[0] = ""`).
- On the MIRAGE scripts (311 files): 20523 comma spaces in 276 files, 1207 initial values, 208 constructor lines, 4 more
  empty strings; no new errors and a second Format changes nothing.

## 0.6.0 (2026-11-28)

Format (Format Document, and **USL: Format all scripts**) does more. Every new step has its own setting and can be switched off.

- **Spaces around block keywords** (`usl.format.keywordSpaces`, default `around`): `if(x)then` becomes `if (x) then`,
  `for(i = 0)cond(i < iC)iter(i++)do` becomes `for (i = 0) cond (i < iC) iter (i++) do`; also `elseif`, `while`,
  `until`, `switch`, `case`, `return (`. The `outside` setting only puts the space between `)` and the keyword
  (`if(x) then`, `for(i = 0) cond(i < iC) iter(i++) do`).
- **`return (x)` becomes `return x`** (`usl.format.simplify.returnParens`): parentheses around the whole return value are
  removed (`return(false);` becomes `return false;`).
- **No comparisons with true / false** (`usl.format.simplify.boolCompares`): `x == true` and `x != false` become `x`;
  `x == false` and `x != true` become `!x`; `!(x == false)` becomes `x`. An operand that is not a simple name / call gets
  parentheses (`!(a < b)`).
- **Empty strings** (`usl.format.simplify.emptyStrings`): `s == ""` becomes `s.IsEmpty()`, `s != ""` becomes
  `!s.IsEmpty()`, the statement `s = "";` becomes `s.Empty();`. Only where the checker knows the other side is a
  `string`. `CFourCC` (`GetType() == ""`) and unknown types are left as they are.
- These rewrites change code, not only spaces. A file is only rewritten if it still parses afterwards. On the MIRAGE scripts:
  3041 rewrites in 272 of 411 files (1833 return, 644 true/false, 564 empty string), no new errors, and a second Format
  changes nothing.

## 0.5.0 (2026-11-27)

- **AI engine functions:** every engine class and function of the AI module (62 classes, 900 functions) and
  `CAiInterface`, read from PWServer.exe (the script binding descriptors: names, parameter names and types), with a
  description of each (`data/ai_engine.json`). Hover, completion (also functions the scripts never use) and signature
  help show the real parameter names and the description. A script `Think` / `EvtTimeOut` … that overrides an engine
  method shows what the engine does with it.
- **How the engine runs the AI** (brain → modules → goals → tasks, ThinkWait, task timer, pause) checked in the exe and
  described in `docs/AI_ENGINE_FUNCTIONS.md`: `SetThinkWait(n)` = `Think` every n+1 AI updates of 0.2 s game time.

## 0.4.3 (2026-11-26)

- **Fix:** a local that is only changed with `++x` / `--x` inside an expression (`if(++iCNat > 1)then`) was reported
  as "assigned but never read". A prefix `++` / `--` now counts as a read, like the postfix `x++` already did.
- **Format puts spaces around operators** (`usl.format.operatorSpaces`, default on): `var int iTotalTargets=0`
  becomes `var int iTotalTargets = 0`, `if(a!=b+1)` becomes `if(a != b + 1)`. Applies to all binary operators
  (`+ - * / % == != < > <= >= && || & | << >>`) and assignments (`= += -= *= /= |= &=`), also in `var` / `const`
  initial values. Unary operators (`-1`, `!b`, `++i`, `^p`), `cast<…>` and `procref<…>` are not changed. Only a
  missing space is added; existing spaces, tabs and line breaks stay as they are.

## 0.4.2 (2026-11-24)

- **Only compared with null:** a local whose value is only used in `x==null` / `x!=null` now gets the warning
  *Variable 'x' is only compared with null, its value is never used* (setting `usl.nullCheckOnlyVariables`, default
  on). Quick fix: the initial value goes into the check and the declaration is removed, when the check is the `if`
  right after the declaration.
- **Remove unused variables** now also handles an assignment used as a value: `return iLevel=x;` becomes
  `return x;` (before, such a variable was kept with "written in a way that can't be removed safely").

## 0.4.1 (2026-11-23)

- **Format aligns member declarations** (`usl.format.alignMembers`, default on): `var` / `const` lines directly
  inside a class that follow each other without an empty line get their names in one column, with tabs (the first
  tab stop after the longest type), or spaces if the editor uses spaces. Inside the prefix (`export var ^CList`),
  several spaces become one. Local variables are not aligned.

## 0.4.0 (2026-11-23)

- **Mod load order** (`usl.modLoadOrder`, `usl.mods`, commands *USL: Select mods* / *USL: Show the mod load order*):
  reads `Data/Info/*.info` and the script lists `Game.ini`, `Server.ini`, `Ai.ini`, `Leveleditor.ini`, and checks each
  file with exactly the files the game compiles with it. Fixes unknown types from game files that the mod doesn't
  replace (`CSequenceCameraModule`) and duplicate-class warnings between files of different lists
  (`GameCameraModule.usl` / `GameCameraModuleLE.usl`). Files the game doesn't compile get a hint.
- **Remove unused variables:** quick fix for one variable or a file; command *USL: Remove unused variables in all
  files* (`usl.removeUnusedVariables.calls`).
- **Format:** Format Document and command *USL: Format all .usl files*: indentation by block structure, trailing
  spaces (`usl.format.innerSpaces`).
- `case(1) do:` (a `:` after `do`) is accepted without a warning.
- Naming check: after the prefix the name must go on with a capital letter or a digit, so `i_j` is now reported;
  `iMC` stays correct.

## 0.3.0 (2026-11-20)

- **Naming convention check** (`usl.namingPrefixes`, default `warning`): every member, parameter and local must start
  with its scope prefix and the letters of its type, in this order, e.g. `iCurAttacks` (int), `m_apxButtons`
  (member `array ^CButton`), `p_rxList` (ref parameter). Constants are not checked.

## 0.2.0 (2026-11-20)

- **Rename** (`F2`, or `Ctrl+R Ctrl+R` as in Visual Studio): classes, fields, procedures (with overrides and
  overloads), parameters, locals, across the workspace. Engine names, names from the game's scripts and procedures
  the engine may call by name are refused.
- A qualified type name `COuter.CInner` now counts as a reference to `COuter` too (Find References, rename).

## 0.1.1 (2026-11-20)

- A call in brackets, `(p^.Do());`, is no longer reported as "Expression has no effect" (7 false warnings in MIRAGE,
  e.g. `(cast<CFightingObj>(pxWorker)^.ShowWeapons());`).
- New warning: a loop that always ends in its first pass (every path of its body returns or breaks, no `continue`).

## 0.1.0 (2026-11-20)

First version: syntax highlighting, IntelliSense (completion, hover, signature help, go to definition, find
references, outline, workspace symbols), diagnostics (syntax, types, names, members, argument counts, constants,
unused variables and procedures, dead code), snippets. Engine catalog built from the MIRAGE `master` (`b320f9bb`)
scripts and the PWClient / PWServer name tables.
