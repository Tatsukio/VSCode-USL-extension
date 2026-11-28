# Changelog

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
