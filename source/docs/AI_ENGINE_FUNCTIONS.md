# AI engine functions (PWServer.exe)

Every built-in (engine) class and function that the AI scripts (`Scripts/Ai`) can use, with the exact parameter names
and types from the exe, and what each one does. The same text appears in VS Code when you hover a call or an override
(USL extension 0.5.0).

- **Source:** `PWServer.exe` WinFix (SHA-256 `09230f07…`). The exe contains, for each script class, a descriptor with
  its methods, parameter names and types; the signatures below come from there, so they are complete (also functions no
  script uses yet).
- **"(exe)"** marks behaviour read from the machine code of the exe. The other descriptions come from the names, the
  parameters and how the Base / MIRAGE scripts use the functions.
- `CAiInterface` is in the server module (static functions for triggers and game scripts); all other classes are in
  the AI module.

## How the engine runs the AI (exe)

One **AI update** happens once per **server tick** (0.2 s of game time; the server frame `0x4be7c0` calls the world
update `0x42d490`, which calls the AI manager `0x4d9b00`):

1. **AI manager** → every **brain** (`CAiBrain`, one per computer player), `0x4d0e80`.
2. **Brain:** if paused (`SetPaused(true)`), nothing else happens for this player. Otherwise it updates its modules in
   this order: Control, Economy, Fight, Defense, Area, then any extra modules (`AddModule`).
3. **Module** (`CAiModule`, `0x4e57b0`): a counter goes up by 1; when it is **greater than the module's ThinkWait**,
   the engine calls the module's script `Think()` and resets the counter. Then **every goal** of the module is updated,
   every tick, whatever the module's ThinkWait.
4. **Goal** (`CAiGoal`, `0x4d25c0`): only if **active** (`Activate()`; a new goal is inactive, `Deactivate()` stops
   it). Every task of the goal is updated; then the goal's counter goes up; when it is **greater than the goal's
   ThinkWait**, the script `Think()` is called and the counter is reset.
5. **Task** (`CAiTask`, `0x4f8960`): only while the task is started (state not TS_Invalid / TS_Init). The task timer
   counts down (see `SetTimer`; at 0 the script `EvtTimeOut()` is called, again every tick until the task ends);
   then, like the goal, `Think()` every ThinkWait+1 updates.

**So `SetThinkWait(n)` means: `Think()` runs every n+1 AI updates = every (n+1) × 0.2 s of game time.** With 0 it
runs every update. The base scripts use e.g. `SetThinkWait(5+iType)` with `iType = 1+Random.GetInt()%iNumPlayers`, so
the computer players' goals don't all think in the same update.


## Classes

[CAiAllocation](#caiallocation), [CAiAllocationMgr](#caiallocationmgr), [CAiArea](#caiarea), [CAiAreaList](#caiarealist), [CAiAttackInfo](#caiattackinfo), [CAiAttribs](#caiattribs), [CAiBrain](#caibrain), [CAiBrain.ICostFunction](#caibrainicostfunction), [CAiConstructionInfo](#caiconstructioninfo), [CAiConstructionInfoPtr](#caiconstructioninfoptr), [CAiDefenseInfo](#caidefenseinfo), [CAiEliza](#caieliza), [CAiExplorationInfo](#caiexplorationinfo), [CAiGoal](#caigoal), [CAiGoalHndl](#caigoalhndl), [CAiInterface](#caiinterface), [CAiManagedMine](#caimanagedmine), [CAiManagedMineArray](#caimanagedminearray), [CAiMap](#caimap), [CAiMapQuery](#caimapquery), [CAiMaps](#caimaps), [CAiMineMgr](#caiminemgr), [CAiMinePos](#caiminepos), [CAiModule](#caimodule), [CAiNeed](#caineed), [CAiNeedArray](#caineedarray), [CAiNeedPtr](#caineedptr), [CAiNodeInstance](#cainodeinstance), [CAiNodeInstanceArray](#cainodeinstancearray), [CAiObjClusterGroup](#caiobjclustergroup), [CAiObjQuery](#caiobjquery), [CAiObjWrap](#caiobjwrap), [CAiObjWrapList](#caiobjwraplist), [CAiOutpost](#caioutpost), [CAiPath](#caipath), [CAiPathObjInfo](#caipathobjinfo), [CAiPathObjInfo.CSpot](#caipathobjinfocspot), [CAiPathPtr](#caipathptr), [CAiPlayerShoreInfo](#caiplayershoreinfo), [CAiPointList](#caipointlist), [CAiPyramid](#caipyramid), [CAiRequestInfo](#cairequestinfo), [CAiSensor](#caisensor), [CAiShoreInfo](#caishoreinfo), [CAiSolution](#caisolution), [CAiSolutionArray](#caisolutionarray), [CAiTask](#caitask), [CAiTaskHndl](#caitaskhndl), [CAiTaskList](#caitasklist), [CAiTechTree](#caitechtree), [CAiTransferInfo](#caitransferinfo), [CAiWallDef](#caiwalldef), [CAiWallPlacer](#caiwallplacer), [CAiWrap](#caiwrap), [CUOFReaderNode](#cuofreadernode), [CUOFWriterNode](#cuofwriternode), [IAiMgr](#iaimgr), [IAiModuleArea](#iaimodulearea), [IAiModuleControl](#iaimodulecontrol), [IAiModuleDefense](#iaimoduledefense), [IAiModuleEconomy](#iaimoduleeconomy), [IAiModuleFight](#iaimodulefight)


### CAiAllocation

The result of an allocation: which units (objects / subjects) were assigned to a solution for a task.


| Function | Description |
|---|---|
| `int AddEntry(CAiNeedPtr p_pxNeed, bool p_bOptional)` | Adds a need to the allocation (optional or required); returns its index. |
| `void Clear()` | Empties the allocation. |
| `void ClearFailedUnits()` | Forgets the units that failed. |
| `CAiObjWrapList GetAllObjs()` | All allocated objects. |
| `^IAllocator GetAllocator()` | The allocator (task) the allocation belongs to. |
| `bitset GetDIDCheckMode()` | Check mode for the allocated units (DIDCM_None, DIDCM_ObjTargetWall, DIDCM_ObjTargetArea). |
| `CAiNeedPtr GetFailedNeed(int p_iIdx)` | The need of the i-th failed unit. |
| `int GetFailedUnitIndex(int p_iIdx)` | Index of the i-th failed unit. |
| `int GetLockedCount(int p_iIdx)` | Number of locked units for the i-th need. |
| `CAiNeedPtr GetNeed(int p_iIdx)` | The i-th need. |
| `int GetNumFailedUnits()` | Number of failed units. |
| `int GetNumObjects()` | Number of objects (things to work on, e.g. a building site). |
| `int GetNumSubjects()` | Number of subjects (units that do the work). |
| `CAiObjWrap GetObject(int p_iIdx)` | The i-th object. |
| `CAiObjWrapList GetObjects()` | All objects. |
| `CAiObjWrapList GetObjs(int p_iIdx)` | The objects of the i-th need. |
| `int GetOutPostId()` | Outpost of the allocation. |
| `real GetPriority()` | Priority of the allocation. |
| `^CAiSolution GetSolution()` | The solution the units were allocated for. |
| `CAiObjWrap GetSubject(int p_iIdx)` | The i-th subject. |
| `CAiObjWrapList GetSubjects()` | All subjects. |
| `vec3 GetTarget()` | Target position. |
| `bool HasFailedUnits()` | True if units failed (died, could not reach …). |
| `bool IsOptional(int p_iIdx)` | True if the i-th need is optional. |
| `int NumAllocUnits()` | Number of allocated units. |
| `void SetDIDCheckMode(bitset p_dwDIDCheckMode)` | Sets the check mode. |
| `void SetOutPostId(int p_iOutPostId)` | Sets the outpost. |
| `void SetTarget(vec3 p_kvrPos)` | Sets the target position. |
| `void SetUsed(bool p_bUsed)` | Marks the allocation as used (it is not given back automatically). |


### CAiAllocationMgr

Assigns the player's units to tasks (allocation) and locks them, so two tasks don't use the same unit.


| Function | Description |
|---|---|
| `bool CanAllocate(^CAiSolution p_pxSolution, int p_iOutPostId, bool p_bCreateOnFail)` | True if the units for a solution could be allocated now (in the outpost); p_bCreateOnFail: queue production of what is missing. |
| `bool CancelAllocation(^CAiAllocation p_pxAllocation)` | Cancels a queued allocation. |
| `bool CheckNIConsistency(ref CAiObjWrap p_xrOW)` | Checks the node-instance counters of a unit (debugging). |
| `bool ExternalLock(CAiObjWrap p_xUnit, string p_krsReason)`<br>`bool ExternalLock(CAiObjWrap p_xUnit)` | Locks a unit so that no task allocates it (with a reason for the debug output). |
| `bool ExternalUnlock(CAiObjWrap p_xUnit)` | Unlocks a unit locked with ExternalLock. |
| `int GetRealLockedCount(^CAiNodeInstance p_pxNI)` | Number of really locked units of a node instance. |
| `bool IsUnitLocked(ref CAiObjWrap p_xrOW, bool p_bIncludeUnlockable, bool p_bNormal, bool p_bExternal)` | True if the unit is locked (choose: unlockable, normal and / or external locks). |
| `^CAiAllocation QueueAllocation(^IAllocator p_pxAllocator, ^CAiSolution p_pxSolution, real p_fPriority, int p_iOutpostId, int p_iNumRetries, bool p_bCreateOnFail, bool p_bDontAddFailed, bool p_bCheckCanAlloc)` | Queues an allocation: the manager collects units for the solution (p_iNumRetries tries, p_bCreateOnFail: produce missing units) and calls EvtAllocationComplete / EvtAllocationFailed of the allocator (task). |
| `bool ReturnAllocation(^CAiAllocation p_pxAllocation)` | Gives the units of an allocation back (unlocks them). |


### CAiArea

A cell of the AI maps (area coordinates X / Y), convertible to and from world positions.


| Function | Description |
|---|---|
| `static void AreaToVec3(int p_iX, int p_iY, ref vec3 po_kvrPos)` | World position of an area. |
| `static real FloatToAreaFloat(real p_fValue)` | Converts a world distance to area units. |
| `vec3 GetWorldCenterPos()` | World position of the centre. |
| `int GetX()` | X. |
| `int GetY()` | Y. |
| `void SetWorldPos(vec3 p_vPos)` | Sets the area from a world position. |
| `void SetX(int p_iX)` | Sets X. |
| `void SetY(int p_iY)` | Sets Y. |
| `static void Vec3ToArea(vec3 p_kvrPos, ref int po_irX, ref int po_irY)` | Area coordinates of a world position. |


### CAiAreaList

A list of CAiArea.


| Function | Description |
|---|---|
| `void AddArea(int p_iX, int p_iY)` | Appends an area. |
| `void AddAreaFromWorldPos(vec3 p_kvrPos)` | Appends the area of a world position. |
| `ref CAiArea GetArea(int iIndex)` | The i-th area. |
| `int GetNumEntries()` | Number of areas. |


### CAiAttackInfo

*Inherits CAiRequestInfo.*

An attack request (inherits CAiRequestInfo): targets, position, enemy owner, strength / risk and which unit kinds may be used (AT_* flags).


| Function | Description |
|---|---|
| `bool CanUse(bitset p_dwAttackType)` | True if the unit kinds of p_dwAttackType may be used (AT_Infantry, AT_Cavalry, AT_Vehicles, AT_Ships, AT_Closed, AT_Ranged, AT_Support). |
| `void ClearCanUse()` | Allows no unit kind. |
| `void CopyFrom(^CAiAttackInfo p_kpxOther)` | Copies another attack info. |
| `int GetIslandID()` | Island of the target. |
| `int GetOutpostID()` | Outpost the attack starts from. |
| `int GetOwner()` | Enemy player. |
| `vec3 GetPos()` | Attack position. |
| `real GetRisk()` | Risk value. |
| `ref string GetStrategy()` | Strategy name. |
| `real GetStrength()` | Wanted strength. |
| `ref CAiObjWrapList GetTargets()` | Target objects. |
| `bool op_Equal(CAiAttackInfo p_krxOther)` | Same attack? |
| `void SetCanUse(bitset p_dwAttackType, bool p_bEnable)` | Allows / forbids unit kinds. |
| `void SetIslandID(int p_iIslandID)` | Sets the island. |
| `void SetOutpostID(int p_iOutpostID)` | Sets the outpost. |
| `void SetOwner(int p_iOwner)` | Sets the enemy player. |
| `void SetPos(vec3 p_kvrPos)` | Sets the attack position. |
| `void SetRisk(real p_fRisk)` | Sets the risk. |
| `void SetStrategy(string p_sStrategy)` | Sets the strategy. |
| `void SetStrength(real p_fStrength)` | Sets the strength. |


### CAiAttribs

A key/value attribute set (strings, ints, reals as text). Used for flags of node instances and query filters.


| Function | Description |
|---|---|
| `bitset BuildKey(string p_ksrKey)` | Internal key (bitset) for an attribute name. |
| `void Clear()` | Removes all attributes. |
| `int FindValue(string p_ksrKey)` | Index of a key, -1 if missing. |
| `string GetAttribDbgString()` | All attributes as text (debugging). |
| `string GetNameByIndex(int p_iIndex)` | Key at an index. |
| `string GetValue(string p_ksrKey)` | Value of a key ("" if missing). |
| `string GetValueByIndex(int p_iIndex)` | Value at an index. |
| `int NumEntries()` | Number of attributes. |
| `bool RemoveKey(string p_ksrKey)` | Removes a key; false if it did not exist. |
| `void SetValue(string p_ksrKey, string p_ksrValue)`<br>`void SetValue(string p_ksrKey, int p_iVal)`<br>`void SetValue(string p_ksrKey, real p_fVal)` | Sets a key (string, int or real value). |


### CAiBrain

The computer player itself: one per AI player. Holds the five modules (Control, Economy, Fight, Area, Defense), the sensor, the pyramid and the allocation manager.


| Function | Description |
|---|---|
| `void AddModule(^CAiModule p_pxModule)` | Adds a module. |
| `void BrainWash()` | Shuts down and re-initialises the Economy, Fight, Area and Defense modules; the Control module stays (exe). |
| `ref CAiAllocationMgr GetAllocationMgr()` | The allocation manager. |
| `^IAiModuleArea GetAreaModule()` | The area module. |
| `^IAiModuleControl GetControlModule()` | The control module. |
| `^CAiBrain.ICostFunction GetCostFunction()` | The cost function. |
| `^IAiModuleDefense GetDefenseModule()` | The defense module. |
| `^IAiModuleEconomy GetEconomyModule()` | The economy module. |
| `^IAiModuleFight GetFightModule()` | The fight module. |
| `int GetNumUnits(int p_iLevel)` | Number of units of a pyramid level. |
| `bool GetPaused()` | True while paused (see SetPaused). |
| `string GetPlayerAttrib(string p_ksrName)` | An attribute of the player. |
| `int GetPlayerId()` | The player id. |
| `^CAiPyramid GetPyramid()` | The pyramid. |
| `ref CAiSensor GetSensor()` | The sensor. |
| `string GetType()` | Brain type (the AI configuration name). |
| `bool IsAIAssistActive()` | True if this brain assists a human player (AI assist) (exe: a flag of the brain). |
| `void RemoveModule(^CAiModule p_pxModule)` | Removes a module. |
| `void SetCostFunction(^CAiBrain.ICostFunction p_pxCostFunction)` | Sets the cost function. |
| `void SetPaused(bool p_bPaused)` | Pauses / resumes the brain. While paused the engine skips the update of all modules, goals and tasks of this brain (exe). |
| `bool SetPlayerAttrib(string p_ksrName, string p_ksrValue)` | Sets an attribute of the player. |
| `void SetPyramid(^CAiPyramid p_pxPyramid)` | Sets the pyramid. |


### CAiBrain.ICostFunction

Cost function used when the AI compares solutions (unit, time and risk cost).


| Function | Description |
|---|---|
| `real CalcRiskCost(real p_fRisk)` | Cost of a risk value. |
| `real CalcTimeCost(real p_fTime)` | Cost of a time. |
| `real CalcUnitCost(CFourCC p_xFourCC, int p_iSize)` | Cost of p_iSize units of a type. |


### CAiConstructionInfo

*Inherits CAiRequestInfo.*

A construction request for the economy module: what (a need), where (position / outpost), and options. Handled through CAiConstructionInfoPtr.


| Function | Description |
|---|---|
| `void CopyFrom(CAiConstructionInfoPtr p_kpxOther)` | Copies another construction info. |
| `static CAiConstructionInfoPtr Create()` | Creates a new construction info. |
| `void Delete()` | Deletes it. |
| `static CAiConstructionInfoPtr FromNeed(CAiNeedPtr p_pxNeed)`<br>`static void FromNeed(CAiConstructionInfoPtr p_pxCInf, CAiNeedPtr p_pxNeed)` | Creates / fills a construction info from a need. |
| `CAiNeedPtr GetNeed()` | What to build. |
| `int GetOutpostId()` | Outpost where to build. |
| `vec3 GetPos()` | Where to build. |
| `bool GetPrepare()` | True if only preparing (e.g. gather resources first). |
| `ref CAiObjWrapList GetUnits()` | Units assigned to the construction. |
| `bool GetWantUnits()` | True if units are wanted. |
| `bool IsUnique()` | True if only one such request may exist. |
| `void SetNeed(CAiNeedPtr p_pxNeed)` | Sets what to build. |
| `void SetOutpostId(int p_iOutpostId)` | Sets the outpost. |
| `void SetPos(vec3 p_vPos)` | Sets the position. |
| `void SetPrepare(bool p_bPrepare)` | See GetPrepare. |
| `void SetUnique(bool p_bUnique)` | See IsUnique. |
| `void SetWantUnits(bool p_bWant)` | See GetWantUnits. |


### CAiConstructionInfoPtr

A reference-counted pointer to a CAiConstructionInfo.


| Function | Description |
|---|---|
| `^CAiConstructionInfo GetConstructionInfo()` | The construction info (null if empty). |
| `bool IsNull()` | True if empty. |
| `bool op_Equal(^CAiConstructionInfo pOrg)`<br>`bool op_Equal(CAiConstructionInfoPtr p_krxConstructionInfo)` | Same? |
| `bool op_NotEqual(CAiConstructionInfoPtr p_krxConstructionInfo)`<br>`bool op_NotEqual(^CAiConstructionInfo pOrg)` | Not the same? |
| `void SetNull()` | Releases it. |


### CAiDefenseInfo

*Inherits CAiRequestInfo.*

A defense request (inherits CAiRequestInfo).


| Function | Description |
|---|---|
| `void CopyFrom(^CAiDefenseInfo p_kpxOther)` | Copies another defense info. |


### CAiEliza

A small chat bot ("Eliza") that answers chat messages to the AI.


| Function | Description |
|---|---|
| `string Process(string p_ksrInput)` | Answer to a chat text. |
| `void Reset()` | Forgets the conversation. |


### CAiExplorationInfo

*Inherits CAiRequestInfo.*

An exploration request (inherits CAiRequestInfo). It also works as an object query (SetOwner, SetType, RegionCircle …, Execute).


| Function | Description |
|---|---|
| `void AddMyEnemiesToSearch(int p_iOwnerId, bool p_bVisible)`<br>`void AddMyEnemiesToSearch(int p_iOwnerId)` | Searches objects of the enemies of player p_iOwnerId (optionally only visible ones). |
| `void AddMyFriendsToSearch(int p_iOwnerId)` | Searches objects of the player's allies. |
| `void AddOtherEnemiesToSearch(int p_iOwnerId)` | Searches objects of other players that are enemies. |
| `void AddOtherFriendsToSearch(int p_iOwnerId)` | Searches objects of other players that are friends. |
| `void CopyFrom(^CAiExplorationInfo p_kpxOther)` | Copies another exploration info. |
| `bool Execute(ref CAiObjWrapList po_axrList)` | Runs the search; fills the list. |
| `void RegionArea(CAiArea p_kxrArea)` | Search in one AI area. |
| `void RegionCircle(vec3 p_kvrCenter, real p_fRadius)` | Search in a circle. |
| `void SetAttribNeg(string p_ksrKey, string p_ksrValue)` | Only objects whose attribute does not have this value. |
| `void SetAttribPos(string p_ksrKey, string p_ksrValue)` | Only objects whose attribute has this value. |
| `void SetClass(string p_ksrClass)` | Only this class. |
| `void SetOwner(int p_iOwner, bool p_bAppend)`<br>`void SetOwner(int p_kiOwner)` | Only this owner (p_bAppend: add to the owners). |
| `void SetOwnerExcept(int p_kiOwner)` | All owners except this one. |
| `void SetType(string p_ksrType, bool p_bAppend)`<br>`void SetType(string p_ksrType)`<br>`void SetType(CFourCC p_kxrType, bool p_bAppend)`<br>`void SetType(CFourCC p_kxrType)` | Only this type (p_bAppend: add to the types). |


### CAiGoal

An AI goal (e.g. "build the village", "attack"). Scripts derive their goals from it. A goal belongs to a module, owns tasks and can send requests.


| Function | Description |
|---|---|
| `void Activate()` | Activates the goal: from now on the engine updates its tasks and calls Think (see SetThinkWait). A new goal is inactive (exe). |
| `void AddTask(^CAiTask p_pxTask)` | Adds a task to the goal. The engine updates the tasks of an active goal every AI update. |
| `bool Deactivate()` | Deactivates the goal: its tasks are no longer updated and Think is no longer called (exe). Returns true. |
| `void EvtRequestAccepted(^CAiRequestInfo p_pxRequest)` | Called when a module accepted a request of this goal (override it). |
| `void EvtRequestFailed(^CAiRequestInfo p_pxRequest)` | Called when a request of this goal failed (override it). |
| `void EvtRequestRejected(^CAiRequestInfo p_pxRequest)` | Called when a module rejected a request of this goal (override it). |
| `void EvtRequestSucceeded(^CAiRequestInfo p_pxRequest)` | Called when a request of this goal succeeded (override it). |
| `^CAiAllocationMgr GetAiAllocationMgr()` | The brain's allocation manager. |
| `^CAiBrain GetAiBrain()` | The brain. |
| `^CAiSensor GetAiSensor()` | The brain's sensor. |
| `^CAiTechTree GetAiTechTree()` | The brain's tech tree. |
| `string GetDbgString()` | Debug text (SetDbgString). |
| `CAiGoalHndl GetHandle()` | A safe handle to the goal. |
| `int GetNumTasks()` | Number of tasks. |
| `real GetPriority()` | Priority (SetPriority). |
| `string GetSaveName()` | Name under which the goal is saved. |
| `^CAiTask GetTask(int p_iIndex)` | The i-th task. |
| `int GetThinkWait()` | The think wait (SetThinkWait). |
| `bool Init(^CAiBrain p_pxBrain)` | Initialises the goal for a brain (override it; call super). |
| `bool IsActive()` | True if activated (Activate / Deactivate). |
| `bool IsEnabled()` | An engine flag, true from the start; no script function changes it (exe). |
| `bool IsPermanent()` | True if permanent (SetPermanent). |
| `bool IsReached()` | True if the goal is reached (override it). |
| `void Load(^CUOFReaderNode p_pxReader)` | Loads the goal (override it to load own data). |
| `void LoadData(^CUOFReaderNode p_pxReaderNode)` | Loads the goal data. |
| `void OnUnitAdded(CAiObjWrap p_kxrOW, ^CAiNodeInstance p_pxInst)` | Called when a new unit of the player appears (with its node instance) (override it). |
| `void OnUserInteraction(CAiObjWrap p_kxrObj)` | Called when a human gives an order to one of the AI units (AI assist) (override it). |
| `void RecalculateCurrentPriority()` | Recomputes the priority (override it). |
| `void RemoveAllRequests()` | Withdraws all requests of the goal. |
| `void RemoveTask(^CAiTask p_pxTask)` | Removes a task. |
| `void RemoveTaskUS(int p_iIndex)` | Removes the task at an index (without keeping the order). |
| `void Save(^CUOFWriterNode p_pxWriter)` | Saves the goal (override it to save own data). |
| `void SetDbgString(string p_krsDbg)` | Sets the debug text. |
| `void SetPermanent(bool p_bPermanent)` | Marks the goal as permanent (a flag of the goal) (exe). |
| `void SetPriority(real p_fPrio)` | Sets the priority (real) (exe: stored in the goal). |
| `void SetRequesterFor(^CAiRequestInfo p_pxInfo)` | Makes this goal the requester of a request: its result events (EvtRequest…) go to this goal. |
| `void SetThinkWait(int p_iThinkWait)` | How often the engine calls Think: Think runs when more than p_iThinkWait AI updates have passed since the last Think, i.e. every p_iThinkWait+1 updates (one AI update = one server tick (0.2 s of game time)). 0 (default) = every update. The tasks of an active goal are updated every update anyway (exe). The base scripts add a random offset (iType = 1+Random.GetInt()%iNumPlayers, e.g. SetThinkWait(5+iType)) so that the goals of different computer players do not all think in the same update. |
| `void Shut()` | Shuts the goal down (override it; call super). |
| `void Think()` | Called by the engine for an active goal, every ThinkWait+1 AI updates (exe). The goal logic goes here. |


### CAiGoalHndl

A safe handle to a goal (stays valid to compare; GetAiGoal() is null when the goal is gone).


| Function | Description |
|---|---|
| `void Clear()` | Empties the handle. |
| `void DoKArc(ref CArc arc)` | Saves / loads the handle. |
| `^CAiGoal GetAiGoal()` | The goal, null if it no longer exists. |
| `bool op_Equal(CAiGoalHndl p_krxOther)` | Same goal? |
| `bool op_Greater(CAiGoalHndl p_krxOther)` | Ordering (for sorting). |


### CAiInterface

Server-side static functions that the trigger actions and game scripts use to control computer players.


| Function | Description |
|---|---|
| `static bool AddEditRegionEconomy(int p_iPlayerId, string p_ksrMapName, string p_ksrRegionName, real p_fValue)` | Sets a value of a region in an AI map of a player (trigger action AIRG, economy maps). |
| `static bool AddEditRegionRessources(int p_iPlayerId, string p_ksrMapName, string p_ksrRegionName, real p_fValue)` | Sets a value of a region in a resource AI map (AIRG). |
| `static bool BlockPyramidSlots(int p_iPlayer, string p_sLimit)` | Blocks pyramid slots of a player (trigger action BLSL). |
| `static bool CallModule(int p_iPlayerId, bitset p_dwModId, string p_ksrCommand)` | Sends a command to a module of a player (AICM). |
| `static bool CheckAIDead(int p_iPlayerID)` | Checks whether the AI player is dead. |
| `static void DumpIslMap()` | Writes the island map to the log (debugging). |
| `static void GameOver(int p_iPlayerId, bool p_bIsPaused)` | Tells the AI of a player that the game is over (p_bIsPaused: only paused). |
| `static bool IsAiPlayer(int p_iPlayerId)` | True if the player is controlled by a brain. |
| `static bool LockUnit(int p_iPlayerId, ref CObjList p_kxrUnits)` | Locks units so the AI does not use them (AILU). |
| `static void OnAiStringEvt(string p_sEvt)` | Sends a text event to the AI (read with CAiSensor.GetAiStringEvt). |
| `static void PlayerLose(int p_iPlayerID)` | Tells the AI that a player lost. |
| `static void PlayerWin(int p_iPlayerID)` | Tells the AI that a player won. |
| `static bool RemRegionEconomy(int p_iPlayerId, string p_ksrVillageType, string p_ksrRegionName)` | Removes a region value (economy map). |
| `static bool RemRegionRessources(int p_iPlayerId, string p_ksrMapName, string p_ksrRegionName)` | Removes a region value (resource map). |
| `static bool SetAggressionMode(int p_iPlayerID, string p_ksrHndls, int p_iAggroState)` | Sets the aggression state of units (AIAM). |
| `static bool SetCustomAttack(int p_iPlayerID, bitset dwModID, string p_ksrCustomAttack)` | Scripted attack (AIFT with custom_attack = 1). dwModID is ignored: the call always goes to the fight module's SetCustomAttack; returns true for any AI player, whatever the script does with the text (exe). |
| `static bool SetFightModuleAttack(int p_iPlayerId, bitset p_dwModId, string p_ksrAttack)` | Old trigger attack (AIFT with custom_attack = 0): goes to the module's SetTriggerAttack. The base scripts need 7 fields and AIFT sends 5, so it never starts an attack (exe + scripts). |
| `static bool SetModuleBehavior(int p_iPlayerId, bitset p_dwModId, string p_ksrBehavior)` | Sets the behaviour of a module of a player (AIBV). |
| `static bool SetPyramidPopLimit(int p_iPlayer, int p_iLimit)` | Sets the population limit of a player (POPL). |
| `static bool Subscribe(int p_iPlayerID, ?sink p_pxSink)` | Registers an event sink for a player. |
| `static void TreeRemoved(vec3 p_vPosition)` | Tells the AI that a tree at a position was removed (wall planning). |
| `static bool UnlockUnit(int p_iPlayerId, ref CObjList p_kxrUnits)` | Unlocks units locked with LockUnit. |
| `static void Unsubscribe(int p_iPlayerID, ?sink p_pxSink)` | Removes an event sink. |


### CAiManagedMine

A sea mine the AI manages.


| Function | Description |
|---|---|
| `string ToString()` | The mine as text. |


### CAiManagedMineArray

A list of CAiManagedMine.


| Function | Description |
|---|---|
| `void Clear()` | Empties it. |
| `ref CAiManagedMine GetMine(int p_iIndex)` | The i-th mine. |
| `int NumEntries()` | Number of mines. |


### CAiMap

A grid of real values over the map (influence maps: enemy strength, resources, build places …). Many operations come in two forms: OpXxx and XxxFast; the 'Fast' ones skip safety checks. 'Flatened' variants ignore the regions.


| Function | Description |
|---|---|
| `ref CAiMap AddFast(CAiMap p_kxrSrcMap)`<br>`ref CAiMap AddFast(CAiMap p_kxrSrcMap, bool p_bFlatened)`<br>`ref CAiMap AddFast(real p_fValue)` | Adds a value or another map, without checks (returns the map). |
| `void AddGradientRadialFast(int p_iX, int p_iY, real p_fStartRadius, real p_fEndRadius, real p_fStartValue, real p_fEndValue)` | Adds a radial gradient around (x, y): p_fStartValue at p_fStartRadius to p_fEndValue at p_fEndRadius. |
| `void AddInfluence(int p_iX, int p_iY, real p_fRadius, real p_fMinValue, real p_fValue)` | Adds an influence around (x, y) that falls off over p_fRadius (not below p_fMinValue). |
| `void AddInfluenceFast(int p_iX, int p_iY, real p_fRadius, real p_fMinValue, real p_fValue)` | AddInfluence without checks. |
| `bool AddRegion(string p_ksrRegion, real p_fValue)` | Adds a value to a map region (named region). |
| `void AddValue(int p_iX, int p_iY, real p_fValue)` | Adds a value to a cell. |
| `void AddValueFast(int p_iX, int p_iY, real p_fValue)` | AddValue without checks. |
| `void AddValueSafe(int p_iX, int p_iY, real p_fValue)` | AddValue that ignores cells outside the map. |
| `void AddValueSafeFast(int p_iX, int p_iY, real p_fValue)` | AddValueSafe without the other checks. |
| `vec3 AiAreaToScapePos(CAiArea p_kxrA)` | World position of an area. |
| `ref CAiMap Blur2Fast(real p_fBlurFactor)` | Blurs the map itself by a factor, without checks (returns the map). |
| `ref CAiMap BlurFast(CAiMap p_xSrcMap, real p_fBlurFactor)`<br>`ref CAiMap BlurFast(CAiMap p_xSrcMap, real p_fBlurFactor, bool p_bFlatened)` | Blurs (spreads values to neighbours) by a factor, without checks (returns the map). |
| `void Clear()` | Sets all cells to 0. |
| `void ClearFast()` | Clear without checks. |
| `void ClearRegions()` | Removes the region values. |
| `void ClearTo(real p_fValue)` | Sets all cells to a value. |
| `void ClearToFast(real p_fValue)` | ClearTo without checks. |
| `ref CAiMap CopyFrom(CAiMap p_kxrMap, bool p_bFlatened)`<br>`ref CAiMap CopyFrom(CAiMap p_kxrMap)` | Copies another map. |
| `ref CAiMap CopyFromFast(CAiMap p_kxrSrcMap, bool p_bFlatened)`<br>`ref CAiMap CopyFromFast(CAiMap p_kxrSrcMap)` | CopyFrom without checks. |
| `ref CAiMap CopyNonZeroFast(CAiMap p_kxrMap)`<br>`ref CAiMap CopyNonZeroFast(CAiMap p_kxrMap, bool p_bFlatened)` | Copies the non-zero cells of another map, without checks (returns the map). |
| `void CopyRegionsFrom(CAiMap p_kxrMap)` | Copies the region values of another map. |
| `bool DelRegion(string p_ksrRegion)` | Removes a region value. |
| `ref CAiMap DilateFast(ref CAiMap po_xrMap, int p_iRadius, real p_fMinVal, real p_fMaxVal, real p_fForegroundValue, real p_fBackgroundValue)` | Morphological dilation (grows areas between p_fMinVal and p_fMaxVal by p_iRadius). |
| `void DrawBox(int p_iX0, int p_iY0, int p_iX1, int p_iY1, real p_fValue)` | Sets a rectangle to a value. |
| `void DrawBoxAdd(int p_iX0, int p_iY0, int p_iX1, int p_iY1, real p_fValue)` | Adds a value to a rectangle. |
| `void DrawLine(int p_iX0, int p_iY0, int p_iX1, int p_iY1, real p_fValue)` | Sets a line to a value. |
| `void DrawLineAdd(int p_iX0, int p_iY0, int p_iX1, int p_iY1, real p_fValue)` | Adds a value along a line. |
| `ref CAiMap ErodeFast(ref CAiMap po_xrMap, int p_iRadius, real p_fMinVal, real p_fMaxVal, real p_fForegroundValue, real p_fBackgroundValue)` | Morphological erosion (shrinks areas). |
| `ref CAiMap FilterFast(real p_fMin, real p_fMax, real p_fValueBelow, real p_fValueAbove)` | Sets cells below p_fMin to p_fValueBelow and above p_fMax to p_fValueAbove, without checks (returns the map). |
| `bool FindAreas(ref CAiAreaList p_xAreaList, ref CAiMapQuery p_xQuery)` | Finds the areas matching a CAiMapQuery. |
| `int FindAreasRadial(ref CAiAreaList po_xrResults, CAiArea p_kxrTarget, int p_iMinDistance, int p_iMaxDistance, real p_fMinValue, real p_fMaxValue)` | Finds areas with values in a range at a distance from a target area. |
| `CAiArea FindMaxArea()` | The area with the largest value. |
| `CAiArea FindMaxAreaRadial(CAiArea p_kxrTarget, int p_iMinDistance, int p_iMaxDistance)` | Largest value at a distance from a target area. |
| `real FindMaxValue()` | The largest value. |
| `CAiArea FindMinArea()` | The area with the smallest value. |
| `CAiArea FindMinAreaRadial(CAiArea p_kxrTarget, int p_iMinDistance, int p_iMaxDistance)` | Smallest value at a distance from a target area. |
| `real FindMinValue()` | The smallest value. |
| `void FlattenRegions()` | Writes the region values into the cells. |
| `ref CAiMap FloodFillDecFast(^CAiMap p_pxBlocker, real p_fDec)` | Flood fill that decreases by p_fDec per cell, stopped by the blocker map, without checks (returns the map). |
| `int GetHeight()` | Height in cells. |
| `ref CAiMap GetRef()` | The map itself (for chaining). |
| `static point GetScapeDimensions()` | Size of the landscape. |
| `bool GetUseRegions()` | True if region values are added when reading. |
| `real GetValue(int p_iX, int p_iY)`<br>`real GetValue(CAiArea p_krxArea)` | Value of a cell (with regions). |
| `real GetValueClamped(CAiArea p_krxArea)`<br>`real GetValueClamped(int p_iX, int p_iY)` | Value; coordinates clamped to the map. |
| `real GetValueClampedNoRegions(int p_iX, int p_iY)`<br>`real GetValueClampedNoRegions(CAiArea p_krxArea)` | Clamped value without regions. |
| `real GetValueNoRegions(int p_iX, int p_iY)`<br>`real GetValueNoRegions(CAiArea p_krxArea)` | Value without regions. |
| `real GetValueSafe(CAiArea p_krxArea)`<br>`real GetValueSafe(int p_iX, int p_iY)` | Value; 0 outside the map. |
| `real GetValueSafeNoRegions(int p_iX, int p_iY)`<br>`real GetValueSafeNoRegions(CAiArea p_krxArea)` | Safe value without regions. |
| `int GetVersion()` | Version counter (changes when the map changes). |
| `int GetWidth()` | Width in cells. |
| `void Init(int p_iXSize, int p_iYSize, int p_iPlayerId, bool p_bVisible)`<br>`void Init(int p_iXSize, int p_iYSize, int p_iPlayerId)` | Creates the map (size, player, visible for debugging). |
| `bool IsDirty()` | True if changed since the last update. |
| `bool IsInitialized()` | True after Init. |
| `ref CAiMap MaxFast(CAiMap p_xSrcMap, bool p_bFlatened)`<br>`ref CAiMap MaxFast(CAiMap p_xSrcMap)` | Cell-wise maximum with another map, without checks (returns the map). |
| `ref CAiMap MinFast(CAiMap p_xSrcMap, bool p_bFlatened)`<br>`ref CAiMap MinFast(CAiMap p_xSrcMap)` | Cell-wise minimum with another map, without checks (returns the map). |
| `ref CAiMap MosaicFast(real p_fThreshold, real p_fStartValue, real p_fStep)` | Mosaic (block) quantisation, without checks (returns the map). |
| `ref CAiMap MultiplyFast(real p_fValue)`<br>`ref CAiMap MultiplyFast(CAiMap p_kxrSrcMap, bool p_bFlatened)`<br>`ref CAiMap MultiplyFast(CAiMap p_kxrSrcMap)` | Multiplies by a value or another map, without checks (returns the map). |
| `ref CAiMap MultMosaicFast(vec3 p_kvrMosPos)`<br>`ref CAiMap MultMosaicFast(int p_iIslandId)` | Multiplies by the mosaic (island) mask of a position or island. |
| `ref CAiMap NormalizeFast()` | Scales the values to 0..1, without checks (returns the map). |
| `ref CAiMap OpAdd(real p_fValue)`<br>`ref CAiMap OpAdd(CAiMap p_kxrMap)`<br>`ref CAiMap OpAdd(CAiMap p_kxrMap, bool p_bFlatened)` | Adds a value or another map (returns the map). |
| `ref CAiMap OpBlur(CAiMap p_kxrSrcMap, real p_fBlurFactor)`<br>`ref CAiMap OpBlur(CAiMap p_kxrSrcMap, real p_fBlurFactor, bool p_bFlatened)` | Blurs another map into this one by a factor (returns the map). |
| `ref CAiMap OpBlur2(real p_fBlurFactor)` | Blurs the map itself by a factor (returns the map). |
| `ref CAiMap OpCopyNonZero(CAiMap p_kxrMap)`<br>`ref CAiMap OpCopyNonZero(CAiMap p_kxrMap, bool p_bFlatened)` | Copies the non-zero cells of another map (returns the map). |
| `ref CAiMap OpenFast(int p_iRadius, real p_fMinVal, real p_fMaxVal, real p_fForegroundValue, real p_fBackgroundValue)` | Morphological opening (erode, then dilate). |
| `ref CAiMap OpFilter(real p_fMin, real p_fMax, real p_fValueBelow, real p_fValueAbove)` | Sets cells below p_fMin to p_fValueBelow and above p_fMax to p_fValueAbove (returns the map). |
| `ref CAiMap OpFloodFillDec(^CAiMap p_pxBlocker, real p_fDec)` | Flood fill that decreases by p_fDec per cell, stopped by the blocker map (returns the map). |
| `ref CAiMap OpMax(CAiMap p_kxrSrcMap, bool p_bFlatened)`<br>`ref CAiMap OpMax(CAiMap p_kxrSrcMap)` | Cell-wise maximum with another map (returns the map). |
| `ref CAiMap OpMin(CAiMap p_kxrSrcMap, bool p_bFlatened)`<br>`ref CAiMap OpMin(CAiMap p_kxrSrcMap)` | Cell-wise minimum with another map (returns the map). |
| `ref CAiMap OpMosaic(real p_fThreshold, real p_fStartValue, real p_fStep)` | Mosaic (block) quantisation (returns the map). |
| `ref CAiMap OpMultiplication(CAiMap p_kxrMap, bool p_bFlatened)`<br>`ref CAiMap OpMultiplication(real p_fValue)`<br>`ref CAiMap OpMultiplication(CAiMap p_kxrMap)` | Multiplies by a value or another map (returns the map). |
| `ref CAiMap OpNormalize()` | Scales the values to 0..1 (returns the map). |
| `ref CAiMap OpQuantisation(real p_fMin, real p_fMax, real p_fValue)` | Quantises values between p_fMin and p_fMax to steps of p_fValue (returns the map). |
| `ref CAiMap OpSharpen(real p_fFactor)` | Sharpens (returns the map). |
| `ref CAiMap OpSubtract(CAiMap p_kxrMap)`<br>`ref CAiMap OpSubtract(CAiMap p_kxrMap, bool p_bFlatened)`<br>`ref CAiMap OpSubtract(real p_fValue)` | Subtracts a value or another map (returns the map). |
| `ref CAiMap OpThreshold(real p_fThreshold, real p_fLowValue, real p_fHighValue, real p_fBlend)` | Sets cells to p_fLowValue / p_fHighValue by a threshold (with blending) (returns the map). |
| `ref CAiMap QuantisationFast(real p_fMin, real p_fMax, real p_fValue)` | Quantises values between p_fMin and p_fMax to steps of p_fValue, without checks (returns the map). |
| `CAiArea ScapePosToAiArea(vec3 p_kvrPos)`<br>`CAiArea ScapePosToAiArea(vec3 p_kvrPos)` | Area of a world position. |
| `void SetDebugMultiplier(real p_fMult)` | Scale for the debug display. |
| `void SetDirty(bool p_bDirty)` | Marks the map as changed. |
| `void SetName(string p_sName)` | Sets the name. |
| `void SetUseRegions(bool p_bUseRegions)` | See GetUseRegions. |
| `void SetValue(int p_iX, int p_iY, real p_fValue)`<br>`void SetValue(CAiArea p_kxrArea, real p_fValue)` | Sets a cell. |
| `void SetValueFast(int p_iX, int p_iY, real p_fValue)`<br>`void SetValueFast(CAiArea p_kxrArea, real p_fValue)` | SetValue without checks. |
| `void SetValueSafe(CAiArea p_kxrArea, real p_fValue)`<br>`void SetValueSafe(int p_iX, int p_iY, real p_fValue)` | SetValue that ignores cells outside the map. |
| `void SetValueSafeFast(CAiArea p_kxrArea, real p_fValue)`<br>`void SetValueSafeFast(int p_iX, int p_iY, real p_fValue)` | SetValueSafe without the other checks. |
| `ref CAiMap SharpenFast(real p_fFactor)` | Sharpens, without checks (returns the map). |
| `void SkeletizeEx(real p_fThreshold, real p_fClearValue, int p_iIterations)`<br>`void SkeletizeEx(int p_iXStart, int p_iYStart, int p_iXEnd, int p_iYEnd, real p_fThreshold, real p_fClearValue, int p_iIterations)` | Thins areas above a threshold to lines (skeleton), in the whole map or a rectangle. |
| `ref CAiMap SubtractFast(CAiMap p_kxrSrcMap, bool p_bFlatened)`<br>`ref CAiMap SubtractFast(CAiMap p_kxrSrcMap)`<br>`ref CAiMap SubtractFast(real p_fValue)` | Subtracts a value or another map, without checks (returns the map). |
| `ref CAiMap ThresholdFast(real p_fThreshold, real p_fLowValue, real p_fHighValue, real p_fBlend)` | Sets cells to p_fLowValue / p_fHighValue by a threshold (with blending), without checks (returns the map). |
| `void UpdateBitmap(CAiArea p_kxrArea)`<br>`void UpdateBitmap()`<br>`void UpdateBitmap(int p_iX, int p_iY)`<br>`void UpdateBitmap(int p_iX0, int p_iY0, int p_iX1, int p_iY1)` | Updates the debug bitmap (all, a cell, an area or a rectangle). |
| `void UpdateVersion()`<br>`void UpdateVersion(int p_iVersionNumber)` | Increments / sets the version. |
| `bool ValidCoords(int p_iX, int p_iY)` | True if (x, y) is inside the map. |


### CAiMapQuery

Search conditions for CAiMap.FindAreas.


| Function | Description |
|---|---|
| `void AddEqualCondition(real p_fValue)` | Find areas with this value. |
| `void Clear()` | Resets it. |
| `void SetSearchMax()` | Find the maximum. |
| `void SetSearchMin()` | Find the minimum. |


### CAiMaps

The named AI maps of a player (GetAiMap) and block / world position conversion.


| Function | Description |
|---|---|
| `void BlockPosToWorldPos(int p_iX, int p_iY, ref vec3 po_vrPos)` | World position of a map block. |
| `ref CAiMap GetAiMap(string p_sName, int p_iPlayerID)` | The AI map with this name for a player (e.g. "DefensiveCoverage", "Enemy"). |
| `int GetMapHeight()` | Map height in blocks. |
| `int GetMapWidth()` | Map width in blocks. |
| `bool HasAiMap(string p_sName)` | True if the map exists. |
| `void WorldPosToBlockPos(vec3 p_kvrPos, ref int po_irX, ref int po_irY)` | Block of a world position. |


### CAiMineMgr

Plans where the AI places sea mines.


| Function | Description |
|---|---|
| `bool GetNextMineGroup(ref CAiManagedMineArray p_rxMineGroup, int p_iMaxMines)` | The next group of up to p_iMaxMines mine positions to place. |
| `bool Init(^CAiBrain p_pxBrain)` | Initialises for a brain. |
| `void UpdateMinePositions()` | Recomputes the mine positions. |


### CAiMinePos

A position (area coordinates) for a sea mine.


| Function | Description |
|---|---|
| `int GetX()` | X (area coordinates). |
| `int GetY()` | Y (area coordinates). |


### CAiModule

An AI module (Control, Economy, Fight, Area, Defense). Scripts derive the module classes from it; a module owns goals.


| Function | Description |
|---|---|
| `void AddGoal(^CAiGoal p_pxGoal, bool p_bCheckIfExists)`<br>`void AddGoal(^CAiGoal p_pxGoal)` | Adds a goal to the module (p_bCheckIfExists: not twice). The engine updates all goals of the module every AI update (exe). |
| `bool Call(string p_ksrCommand)` | Runs a module command (text); the trigger action AICM uses it. |
| `^CAiBrain GetBrain()` | The brain. |
| `string GetExtraData()` | Extra data text (SetExtraData). |
| `^CAiGoal GetGoal(int p_iIdx)` | The i-th goal. |
| `int GetThinkWait()` | The think wait (SetThinkWait). |
| `bool Init(^CAiBrain p_pxBrain, bool p_bReInit)` | Initialises the module for a brain (p_bReInit after BrainWash). |
| `void Load(^CUOFReaderNode p_pxReader)` | Loads the module. |
| `int NumGoals()` | Number of goals. |
| `void OnUnitAdded(CAiObjWrap p_kxrOW, ^CAiNodeInstance p_pxInst)` | Called when a new unit of the player appears. |
| `void OnUserInteraction(CAiObjWrap p_kxrObj)` | Called when a human gives an order to an AI unit. |
| `void RemoveGoal(^CAiGoal p_pxGoal, bool p_bCheckIfExists)`<br>`void RemoveGoal(^CAiGoal p_pxGoal)` | Removes a goal. |
| `void Save(^CUOFWriterNode p_pxWriter)` | Saves the module. |
| `bool SetBehavior(string p_ksrBehavior)` | Sets the behaviour (e.g. "Dodo", "Turtle"); the trigger action AIBV uses it. |
| `void SetExtraData(string p_ksrData)` | Sets the extra data text. |
| `void SetThinkWait(int p_iThinkWait)` | How often the engine calls the module's Think: every p_iThinkWait+1 AI updates (one AI update = one server tick (0.2 s of game time)); 0 = every update. The goals of the module are updated every AI update regardless (exe). |
| `bool SetTriggerAttack(string p_ksrAttack)` | Old trigger attack command (the trigger action AIFT without custom_attack). The base scripts need 7 "/"-separated fields; AIFT sends 5, so it never works. |
| `void Shut()` | Shuts the module down. |
| `void Think()` | Called by the engine every ThinkWait+1 AI updates (exe). |


### CAiNeed

A requirement: "n instances of one of these node instances". Solutions are made of needs (required / optional). Created with CAiNeed.Create(), handled through CAiNeedPtr.


| Function | Description |
|---|---|
| `bool CheckAdditionalDataCondition()` | True if the extra condition (SetAdditionalData) is met. |
| `bool CheckAdditionalDataConditionForUnit(ref CAiObjWrap p_xrOW)` | True if a unit meets the extra condition. |
| `^CAiNodeInstance ComputeBestNI(CFourCC p_kxrHeur)` | The best node instance for this need, by heuristic p_kxrHeur. |
| `bool CopyFromOther(CAiNeed p_kxrSrcNeed)` | Copies another need. |
| `static CAiNeedPtr Create()`<br>`static CAiNeedPtr Create(int p_iNeededInstanceCount)`<br>`static CAiNeedPtr Create(bool p_bLockable, int p_iNeededInstanceCount)` | Creates a need (optionally lockable, with the number of instances needed). |
| `void DebugDump()` | Writes the need to the log. |
| `CFourCC GetAdditionalDataType()` | Type of the extra condition. |
| `int GetAdditionalDataValue()` | Value of the extra condition. |
| `int GetAllPrerequisitesInstanceCount()`<br>`int GetAllPrerequisitesInstanceCount(int p_iOutpostId)` | Sum of existing instances of all node instances of the need (optionally in one outpost). |
| `int GetAllPrerequisitesLockCount()` | Sum of locked instances. |
| `int GetAllPrerequisitesMaxInstanceCount()` | Sum of the maximum instances. |
| `int GetAllPrerequisitesPendingCount()` | Sum of instances being produced. |
| `int GetAllPrerequisitesUnlockedCount()` | Sum of free instances. |
| `int GetNeededInstanceCount()` | How many instances are needed. |
| `bool HasAdditionalDataCondition()` | True if an extra condition is set. |
| `bool IsGlobal()` | True if the need may be met anywhere (not only in the outpost). |
| `bool IsLocation()` | True if the need is a building location. |
| `bool IsLockable()` | True if the instances get locked (used up by the task), false if they only have to exist (e.g. a building as prerequisite). |
| `bool IsResourceNeed()` | True for a resource need. |
| `void SetAdditionalData(CFourCC p_xType, int p_iValue)` | Sets an extra condition (type and value). |
| `void SetGlobal(bool p_bGlobal)` | See IsGlobal. |
| `void SetLocation(bool p_bLocation)` | See IsLocation. |
| `void SetLockable(bool p_bLockable)` | See IsLockable. |
| `void SetNeededInstanceCount(int p_iNeededInstanceCount)` | Sets how many instances are needed. |


### CAiNeedArray

A list of CAiNeedPtr.


| Function | Description |
|---|---|
| `int AddEntry(CAiNeedPtr p_pxNew)` | Appends; returns the index. |
| `void Clear()` | Empties the list. |
| `bool CopyFrom(CAiNeedArray p_kxrOther)` | Copies another list. |
| `int FindEntry(CAiNeedPtr p_pxNeed)` | Index, -1 if missing. |
| `CAiNeedPtr GetAt(int p_iIdx)` | Entry at an index. |
| `int NumEntries()` | Number of entries. |
| `void QSort()` | Sorts the list. |


### CAiNeedPtr

A reference-counted pointer to a CAiNeed.


| Function | Description |
|---|---|
| `^CAiNeed GetNeed()` | The need (null if empty). |
| `bool IsNull()` | True if empty. |
| `bool op_Equal(^CAiNeed pOrg)`<br>`bool op_Equal(CAiNeedPtr p_krxNeed)` | Same need? |
| `bool op_NotEqual(CAiNeedPtr p_krxNeed)`<br>`bool op_NotEqual(^CAiNeed pOrg)` | Not the same need? |
| `void SetNull()` | Releases the need. |


### CAiNodeInstance

The AI's view of one tech tree node (unit class, building, upgrade, resource) for its player: how many exist, are being made, locked, and the solutions (ways) to get more.


| Function | Description |
|---|---|
| `int ChangeInstanceCount(int p_iDiff)` | Adds p_iDiff to the number of existing instances. |
| `void ChangeLockCount(int p_iDiff)` | Adds p_iDiff to the number of locked (used) instances. |
| `void ChangePendingCount(int p_iDiff)` | Adds p_iDiff to the number of instances being produced. |
| `void CheckCounts()` | Checks the counters for consistency (debugging). |
| `string ComputeClassName()` | The object class name of this node. |
| `bool ComputeEarliestPossibleSolutions(^CAiSolutionArray po_pxSolutions, CFourCC p_xHeur)` | Fills po_pxSolutions with the solutions that can be done first, ranked with heuristic p_xHeur. |
| `void DebugDump(int p_iAllowedRecursions)`<br>`void DebugDump()` | Writes the node to the log (optionally with its solutions, p_iAllowedRecursions deep). |
| `int FindOutpostId(CAiObjWrap p_xOW)` | The outpost a unit of this node belongs to. |
| `int FindSolution(^CAiSolution p_pxSolution)` | Index of a solution of this node, -1 if not one of them. |
| `CAiObjWrap GetActualUnit(int p_iIdx)`<br>`CAiObjWrap GetActualUnit(int p_iOutpostId, int p_iIdx)` | The i-th existing unit (optionally of one outpost). |
| `real GetCostCached()` | The last computed cost to get one more instance. |
| `string GetDropsite(int p_iDropSiteIdx)` | Class of the i-th drop site (where workers deliver this resource). |
| `CAiObjWrap GetFirstNonExternalLockedUnit()` | The first unit that is not locked by ExternalLock. |
| `ref CAiAttribs GetFlags()` | The flags (attributes) of the node. |
| `string GetFlagsDbgDump()` | The flags as text. |
| `int GetInstanceCount()`<br>`int GetInstanceCount(int p_iOutpostId)` | Number of existing instances (optionally in one outpost). |
| `int GetLockCount()`<br>`int GetLockCount(int p_iOutpostId)` | Number of locked instances (optionally in one outpost). |
| `int GetMaxInstanceCount()` | The maximum allowed instances (limits). |
| `int GetNumDropsites()` | Number of drop sites. |
| `int GetNumWeapons()` | Number of weapons of the class. |
| `int GetPendingCount()` | Number of instances being produced. |
| `string GetPtrDbgDump()` | Pointer and name as text (debugging). |
| `^CAiSolution GetSolution(int p_iIndex)` | The i-th solution (way to produce this node). |
| `string GetTTPath()` | The tech tree path of the node. |
| `CAiObjWrap GetUnit(int p_iIdx)`<br>`CAiObjWrap GetUnit(int p_iIdx, int p_iOutpostId)` | The i-th unit (optionally of one outpost). |
| `int GetUnlockedCount(int p_iOutpostId)`<br>`int GetUnlockedCount()` | Number of instances that are not locked (free to use), optionally in one outpost. |
| `?obj GetWeapon(int p_iWeapon)` | The i-th weapon. |
| `bool IsContained()` | True if instances are inside something (e.g. passengers). |
| `bool IsDiscrete()` | True for countable things (units, buildings), false for amounts (resources). |
| `bool IsLocationAvailable(int p_iOutpostId, ref string po_srLocationClass)` | True if a location (building place) is free in the outpost; puts its class into po_srLocationClass. |
| `bool IsResource()` | True for a resource node. |
| `bool IsUnitLocked(CAiObjWrap p_xOW)` | True if the unit is locked (in use by a task). |
| `bool IsVirtual()` | True for a virtual node (no object of its own). |
| `bool IsWorker()` | True for a worker class. |
| `bool LockExternalUnit(CAiObjWrap p_xOW)` | Locks a unit for use outside the allocation system. |
| `CAiObjWrap LockUnit(int p_iIdx, int p_iOutpostId)`<br>`CAiObjWrap LockUnit(int p_iIdx)` | Locks the i-th free unit (optionally of one outpost) and returns it. |
| `int NumActualUnits()`<br>`int NumActualUnits(int p_iOutpostId)` | Number of existing units (optionally of one outpost). |
| `int NumSolutions()` | Number of solutions. |
| `void Reset()` | Resets the counters. |
| `int SetInstanceCount(int p_iIC)` | Sets the number of existing instances. |
| `void SetMaxInstanceCount(int p_iMaxInstanceCount)` | Sets the maximum allowed instances. |
| `void SetPendingCount(int p_iCount)` | Sets the number of instances being produced. |
| `void SetTTPath(string p_ksrTTPath)` | Sets the tech tree path. |
| `bool Transfer(ref CAiObjWrap p_xrOW, int p_iSrcOPId, int p_iDstOPId)` | Moves a unit from one outpost to another (bookkeeping). |
| `bool UnlockExternalUnit(CAiObjWrap p_xOW)` | Unlocks a unit locked with LockExternalUnit. |
| `bool UnlockUnit(CAiObjWrap p_xOW)`<br>`bool UnlockUnit(CAiObjWrap p_xOW, int p_iOutpostId)` | Unlocks a unit (optionally of one outpost). |


### CAiNodeInstanceArray

A list of ^CAiNodeInstance.


| Function | Description |
|---|---|
| `int AddEntry(^CAiNodeInstance p_pxNew)` | Appends; returns the index. |
| `void Clear()` | Empties the list. |
| `bool CopyFrom(CAiNodeInstanceArray p_kxrOther)` | Copies another list. |
| `void DeleteEntry(^CAiNodeInstance p_pxNodeInst)` | Removes a node instance. |
| `void DoKArc(ref CArc arc)` | Saves / loads the list. |
| `int FindEntry(^CAiNodeInstance p_pxNodeInst)` | Index, -1 if missing. |
| `^CAiNodeInstance GetAt(int p_iIdx)` | Entry at an index. |
| `int NumEntries()` | Number of entries. |
| `bool SortLevels()` | Sorts the entries by level. |


### CAiObjClusterGroup

Groups objects into clusters by distance (Build), e.g. to find groups of enemies or resources.


| Function | Description |
|---|---|
| `int Build(CAiObjWrapList p_krxObjs, real p_fMaxClusterDistance)`<br>`int Build(CAiObjWrapList p_krxObjs, real p_fMaxClusterDistance, real p_fMaxClusterSize)` | Builds clusters from the objects: objects closer than p_fMaxClusterDistance join a cluster (optional maximum cluster size). Returns the number of clusters. |
| `int FindNearestCluster(vec3 p_krvPos, int p_iNumMinMembers)`<br>`int FindNearestCluster(vec3 p_krvPos)` | The cluster nearest to a position (optionally with at least p_iNumMinMembers members); -1 if none. |
| `vec3 GetClusterCenter(int p_iCluster)` | Centre of a cluster. |
| `int GetClusterPointIdx(int p_iCluster, int p_iPoint)` | Index (in the source list) of a point of a cluster. |
| `vec3 GetClusterPointPos(int p_iCluster, int p_iPoint)` | Position of a point of a cluster. |
| `vec3 GetClusterPosMax(int p_iCluster)` | Upper corner of the cluster bounds. |
| `vec3 GetClusterPosMin(int p_iCluster)` | Lower corner of the cluster bounds. |
| `vec3 GetClusterSize(int p_iCluster)` | Size of the cluster bounds. |
| `int GetMostPopulatedCluster()` | The cluster with the most members. |
| `int NumClusterEntries(int p_iCluster)` | Number of members of a cluster. |
| `int NumClusters()` | Number of clusters. |


### CAiObjQuery

An object search (filters by owner, type, class, attributes, region; optional sorting). Execute fills a CAiObjWrapList.


| Function | Description |
|---|---|
| `void AddMyEnemiesToSearch(int p_iOwnerId)`<br>`void AddMyEnemiesToSearch(int p_iOwnerId, bool p_bVisible)` | Also searches objects of the enemies of player p_iOwnerId (p_bVisible: only those the player sees). |
| `void AddMyFriendsToSearch(int p_iOwnerId)` | Also searches objects of the player's allies. |
| `void AddOtherEnemiesToSearch(int p_iOwnerId)` | Also searches objects of other players that are enemies. |
| `void AddOtherFriendsToSearch(int p_iOwnerId)` | Also searches objects of other players that are friends. |
| `void Clear()` | Resets all filters. |
| `void ClearSorting()` | No sorting. |
| `void Exclude(ref CAiObjWrapList p_xrList)` | Leaves these objects out of the result. |
| `bool Execute(ref CAiObjWrapList p_xSource, ref CAiObjWrapList p_rxResult)`<br>`bool Execute(ref CAiObjWrapList p_xList)` | Runs the search (or filters p_xSource) and fills the list; false if nothing was found. |
| `bitset GetOwnerMask()` | The owners searched (bit per player). |
| `void RegionArea(CAiArea p_kxrArea)` | Search in one AI area. |
| `void RegionCircle(vec3 p_kvrCenter, real p_fRadius)` | Search in a circle. |
| `void SetAttribNeg(string p_ksrKey, string p_ksrValue)`<br>`void SetAttribNeg(string p_ksrKey, int p_iValue)` | Only objects whose attribute does not have this value. |
| `void SetAttribPos(string p_ksrKey, string p_ksrValue)`<br>`void SetAttribPos(string p_ksrKey, int p_iValue)` | Only objects whose attribute has this value. |
| `void SetClass(string p_ksrClass, bool p_bAppend)`<br>`void SetClass(string p_ksrClass)` | Only this class (p_bAppend: add). |
| `void SetOwner(int p_kiOwner)`<br>`void SetOwner(int p_iOwner, bool p_bAppend)` | Only this owner (p_bAppend: add). |
| `void SetOwnerExcept(int p_kiOwner)` | All owners except this one. |
| `void SetSorting(vec3 p_kvrCentre, int p_iMode)` | Sorts the result around a centre (p_iMode). |
| `void SetType(string p_ksrType, bool p_bAppend)`<br>`void SetType(CFourCC p_kxrType, bool p_bAppend)`<br>`void SetType(string p_ksrType)`<br>`void SetType(CFourCC p_kxrType)` | Only this type ('CHTR', 'BLDG' …; p_bAppend: add). |


### CAiObjWrap

A handle to a game object as the AI sees it (unit, building, resource, …). Cheap to copy; check IsValid() before use, the object may be gone.


| Function | Description |
|---|---|
| `bool CanSwim()` | True if the object can move on water. |
| `bool CanWalk()` | True if the object can move on land. |
| `int ComputeLevel()` | The level of the unit (army pyramid level). |
| `void DoKArc(ref CArc arc)` | Saves / loads the handle in a save game archive. |
| `void FromInt(int p_iHandle)` | Sets the wrapped object from an object handle (int). |
| `int GetAge()` | The age (epoch) of the object. |
| `int GetAggroState()` | The aggression state of the unit (AS_StandGround 0, AS_Defensive 1, AS_Aggressive 2). |
| `string GetAttribValue(string p_sKey)` | An attribute of the object as text ("" if not set). |
| `bool GetAttribValueBool(string p_sKey)` | An attribute of the object as bool. |
| `int GetAttribValueInt(string p_sKey)` | An attribute of the object as int. |
| `bool GetCaptain(ref CAiObjWrap po_xrCaptain)` | For a unit in a group: puts the captain into po_xrCaptain; false if there is none. |
| `string GetClassName()` | The object class (e.g. "hu_warrior"). |
| `int GetCurPassengerCount()` | Number of passengers in a transport. |
| `string GetCurrentTask()` | Name of the task the unit is doing now. |
| `real GetFOWRange()` | The fog-of-war (sight) range. |
| `vec3 GetGroupPos(real p_fPosOffset)` | Position of the unit within its group, p_fPosOffset ahead. |
| `int GetHandle()` | The object handle as int (0 = invalid). |
| `bool GetLastMovingDir(ref vec3 p_vrDir, real p_fTime)` | The direction the unit moved during the last p_fTime seconds; false if it did not move. |
| `bool GetLastPos(ref vec3 p_vrPos, real p_fTime)` | Where the unit was p_fTime seconds ago; false if unknown. |
| `string GetName()` | The object name. |
| `int GetOwner()` | The owner (player id, -1 = nobody / wild). |
| `vec3 GetPos()` | The world position. |
| `bool GetSpawnPoint(ref vec3 po_vSpawnPoint)` | For a production building: its rally / spawn point. |
| `string GetTribe()` | The tribe of the object. |
| `CFourCC GetType()` | The object type (FourCC, e.g. 'CHTR', 'BLDG', 'ANML', 'VHCL', 'SHIP'). |
| `bool IsBuilt()` | True when the building is finished. |
| `bool IsGate()` | True for a gate. |
| `bool IsHostile()` | True for a hostile (aggressive) wild animal. |
| `bool IsLinked()` | True if the object is linked to another one (e.g. riding / inside). |
| `bool IsTower()` | True for a tower. |
| `bool IsTrap()` | True for a trap. |
| `bool IsValid()` | True if the object still exists. |
| `bool IsVisible(int p_iPlayerId)` | True if player p_iPlayerId can see the object. |
| `bool IsWall()` | True for a wall piece. |
| `bool IsWallMapObj()` | True if the object is part of the wall map. |
| `bool SetAttribValue(string p_sKey, int p_iVal)`<br>`bool SetAttribValue(string p_sKey, string p_sVal)` | Sets an attribute of the object. |


### CAiObjWrapList

A list of CAiObjWrap.


| Function | Description |
|---|---|
| `int AddEntry(CAiObjWrap p_hNew)` | Appends an object; returns its index. |
| `void Clear()` | Empties the list. |
| `bool CopyFrom(CAiObjWrapList p_kxrOther)` | Copies another list. |
| `void DeleteEntry(int p_iIdx)` | Removes the entry at an index. |
| `void DoKArc(ref CArc arc)` | Saves / loads the list. |
| `int FindEntry(CAiObjWrap p_xObj)` | Index of an object, -1 if not in the list. |
| `ref CAiObjWrap GetAt(int p_iIdx)` | The entry at an index. |
| `int Include(CAiObjWrap p_hNew)`<br>`void Include(CAiObjWrapList p_kxrNew)` | Adds an object (or all objects of a list) if not yet in the list. |
| `int Join(CAiObjWrapList p_kxrOther)` | Appends another list. |
| `int NumEntries()` | Number of entries. |
| `bool op_Equal(CAiObjWrapList p_krxOther)` | True if both lists are equal. |
| `ref CAiObjWrap op_Index(int p_iIdx)` | list[i] |
| `void RemEntry(CAiObjWrap p_xObj)` | Removes an object (keeps the order). |
| `void RemEntryUS(CAiObjWrap p_xObj)` | Removes an object without keeping the order (faster: "unsorted"). |
| `void SetConst(bool p_bVal)` | Marks the list as constant. |
| `int Validate()` | Removes objects that no longer exist; returns the number of entries left. |


### CAiOutpost

An outpost: a separate base area of the AI (an own island or a forward base). Outpost 0 is the main base.


| Function | Description |
|---|---|
| `int GetDynamicIslandId()` | The island id as it is now (islands can change when walls / bridges change). |
| `int GetIslandId()` | The island of the outpost. |
| `ref CAiObjWrapList GetObjects()` | The player's objects that belong to this outpost. |
| `vec3 GetWorldPos()` | Position of the outpost. |
| `void SetIslandId(int p_iId)` | Sets the island. |
| `void SetWorldPos(vec3 p_vPos)` | Sets the position. |


### CAiPath

A path calculated by the sensor (CalcPath).


| Function | Description |
|---|---|
| `bool CalcPathInfo(ref CAiPathObjInfo po_xrLst, int p_iOwner, real p_fRange)` | Fills po_xrLst with the threat along the path (objects of other owners within p_fRange). |
| `real ComputeLength()` | Length of the path. |
| `ref vec3 Get(int p_iIndex)` | The i-th point. |
| `int NumEntries()` | Number of points. |


### CAiPathObjInfo

Information about objects along a path (CalcPathInfo).


| Function | Description |
|---|---|
| `void Clear()` | Empties it. |
| `ref CAiPathObjInfo.CSpot Get(int p_iIndex)` | The i-th spot. |
| `int NumEntries()` | Number of spots. |


### CAiPathObjInfo.CSpot

One spot of a path with the threat there (m_vPos, m_fValue, m_axNearObjects).


### CAiPathPtr

A reference-counted pointer to a CAiPath.


| Function | Description |
|---|---|
| `^CAiPath GetPath()` | The path (null if empty). |
| `bool IsNull()` | True if empty (no path found). |
| `bool op_Equal(^CAiPath pOrg)`<br>`bool op_Equal(CAiPathPtr p_krxPath)` | Same path? |
| `bool op_NotEqual(^CAiPath pOrg)`<br>`bool op_NotEqual(CAiPathPtr p_krxPath)` | Not the same path? |
| `void SetNull()` | Releases it. |


### CAiPlayerShoreInfo

The shore informations of one player.


| Function | Description |
|---|---|
| `ref CAiShoreInfo GetShoreInfo(int p_iIndex)` | The i-th shore. |
| `int NumEntries()` | Number of shores. |


### CAiPointList

A list of world positions (vec3).


| Function | Description |
|---|---|
| `void AddPoint(vec3 p_vNewEntry)` | Appends a position. |
| `void Clear()` | Empties the list. |
| `void DeleteEntry(int p_iIdx)` | Removes the entry at an index. |
| `vec3 GetEntry(int p_iIndex)` | Position at an index. |
| `int GetNumEntries()` | Number of positions. |
| `int NumEntries()` | Number of positions. |


### CAiPyramid

The AI's view of its army pyramid (units per level, limits, level-ups).


| Function | Description |
|---|---|
| `void AddUnit(int p_iLevel, ref CAiObjWrap p_xObj)` | Registers a unit at a level. |
| `string GetBlockSlots()` | The blocked slots (trigger action BLSL) as text. |
| `^CAiBrain GetBrain()` | The brain. |
| `static int GetMaxUnits(int p_iLevel)` | Slots of a level by the game rules. |
| `int GetNumUnits(int p_iLevel)`<br>`int GetNumUnits(int p_iLevel, string p_ksrCaste)` | Number of units at a level (optionally of one caste). |
| `int GetPopulationLimit()` | The population limit. |
| `int GetTotalNumUnits()`<br>`int GetTotalNumUnits(string p_ksrCaste)` | Number of units (optionally of one caste). |
| `int GetUnitLimit(int p_iLevel)` | Slots of a level for this player (limits, blocked slots). |
| `void GetUnits(int p_iLevel, ref CAiObjWrapList p_xList)` | Fills the list with the units of a level. |
| `bool HasMinUnit(int p_iLevel, string p_ksrCaste)` | True if the level has a unit of the caste. |
| `bool KillUnit(ref CAiObjWrap p_krxChar)` | Kills a unit (to free its slot). |
| `void RemoveUnit(int p_iLevel, ref CAiObjWrap p_xObj)` | Unregisters a unit from a level. |
| `void SetBlockSlots(string p_sLimit)` | Sets the blocked slots. |
| `bool SetLevel(ref CAiObjWrap p_krxChar, int p_iTargetLevel)` | Levels a unit up / down to p_iTargetLevel. |
| `void SetPopulationLimit(int p_iLimit)` | Sets the population limit. |


### CAiRequestInfo

Base of the requests that goals send to the modules (attack, defense, exploration, transfer, construction). Carries priority, requester and result; the requester gets EvtRequestAccepted / Rejected / Succeeded / Failed.


| Function | Description |
|---|---|
| `void DoKArc(ref CArc arc)` | Saves / loads the request. |
| `real GetPriority()` | Priority of the request. |
| `string GetRequesterDbgName()` | Name of the requester (debugging). |
| `ref string GetResult()` | Result text (scripts write a reason here, e.g. "attack succeded!"). |
| `CFourCC GetType()` | Request type (FourCC). |
| `bool IsProcessing()` | True while a goal processes the request. |
| `bool IsRequesterValid()` | True if the goal / task that sent it still exists. |
| `void NotifyOnAccepted()` | Calls EvtRequestAccepted of the requester. |
| `void NotifyOnFailed()` | Calls EvtRequestFailed of the requester. |
| `void NotifyOnRejected()` | Calls EvtRequestRejected of the requester. |
| `void NotifyOnSucceeded()` | Calls EvtRequestSucceeded of the requester. |
| `void SetPriority(real p_fPriority)` | Sets the priority. |
| `bool SubscribeProcessor(^CAiGoal p_pxGoalProcessor)` | Registers the goal that processes the request. |
| `void UnSubscribeProcessor()` | Removes the processing goal. |


### CAiSensor

The AI's eyes and hands: questions about the world (map, islands, regions, resources, diplomacy, time) and actions (game commands, building placement, walls, chat).


| Function | Description |
|---|---|
| `void AddCheckpoint(^CAiTask p_pxTask, int p_iId, string p_sTarget, real p_fMaxTime)`<br>`void AddCheckpoint(^CAiTask p_pxTask, int p_iId, string p_sTarget, real p_fMaxTime, vec3 p_vPos, real p_fEstdTime, bool p_bGlobal)`<br>`void AddCheckpoint(^CAiTask p_pxTask, int p_iId, string p_sTarget, real p_fMaxTime, vec3 p_vPos, real p_fEstdTime)` | Watches a target (object name / handle text) for a task: when it reaches the checkpoint the task gets EvtCheckpointReached, after p_fMaxTime EvtCheckpointTimeout (optional position, estimated time, global). |
| `void AddPFFixedBlocker(vec3 p_krvPos, int p_iSize)` | Adds a fixed path-finding blocker of a size at a position. |
| `void AddUnitStatistic(CAiObjWrap p_xrUnit, int p_iValue)` | Adds a value to the statistics of a unit. |
| `void AttackEnd()` | Reports the end of an attack (statistics). |
| `bool BuildTowerNear(vec3 p_kvrPos, string p_ksrTowerClassName, CAiObjWrapList p_kxrWorkers, real p_fMaxDist)` | Orders the workers to build a tower of a class near a position (within p_fMaxDist). |
| `int BuildWallAroundRegion(string p_ksrRegionName, string p_ksrWallClassName, CAiObjWrapList p_kxrWorkers, int p_iMaxTiles)` | Orders the workers to build a wall around a map region (at most p_iMaxTiles pieces); returns the number of pieces placed. |
| `int BuildWallOnLine(^CAiWallDef p_pxWallDef, string p_ksrWallClassName, CAiObjWrapList p_kxrWorkers, int p_iMaxTiles)` | Orders the workers to build a wall along a wall definition; returns the number of pieces placed. |
| `CAiPathPtr CalcPath(vec3 p_kvrPosStart, vec3 p_kvrPosEnd, bool p_bWater, bool p_bAmphibian)` | Calculates a path (by land, water or amphibious). |
| `CAiPathPtr CalcPathIntersectingWalls(vec3 p_kvrPosStart, vec3 p_kvrPosEnd, ref CAiObjWrapList po_raxWalls)` | Calculates a path and lists the walls on it. |
| `CAiPathPtr CalcPathOwner(vec3 p_kvrPosStart, vec3 p_kvrPosEnd, bool p_bWater, bool p_bAmphibian, int p_iOwner)` | Calculates a path for an owner (respects its walls / gates). |
| `int ComputeIslandId(vec3 p_vrPos)` | The island of a position. |
| `int ComputeNeededArea(string p_ksrClass)` | Space a building class needs. |
| `int ComputeOutpostId(vec3 p_vrPos)`<br>`int ComputeOutpostId(CAiObjWrap p_xrOW)` | The outpost of a position or object. |
| `CAiObjWrap CreateObj(string p_ksrClass, int p_iOwner, CGuid p_kxrGuid, vec3 p_kvrPos)`<br>`CAiObjWrap CreateObj(string p_ksrClass, int p_iOwner, vec3 p_kvrPos, vec3 p_kvrRot)`<br>`CAiObjWrap CreateObj(string p_ksrClass, int p_iOwner, CGuid p_kxrGuid, vec3 p_kvrPos, vec3 p_kvrRot)`<br>`CAiObjWrap CreateObj(string p_ksrClass, int p_iOwner, vec3 p_kvrPos)`<br>`CAiObjWrap CreateObj(string p_ksrClass, int p_iOwner)` | Creates an object (class, owner, optional GUID, position, rotation). |
| `CAiObjWrap CreateObjWrap(int p_iHandle)` | A CAiObjWrap for an object handle. |
| `bool CreateOutpost(vec3 p_vrOPPos, ref int po_irOutPostId)` | Creates an outpost at a position; returns its id. |
| `void EnableWallplacer(bool p_bEnable)` | Switches the wall planner on / off. |
| `bool ExecuteGamePlayCommand(CAiObjWrapList p_xSubjects, string p_sCommand, int p_iHndlObject, vec3 p_vPos, string p_sMiscParams)`<br>`bool ExecuteGamePlayCommand(int p_iHndlSubject, string p_sCommand, int p_iHndlObject, vec3 p_vPos, string p_sMiscParams)` | Sends a game command to units, like a player would (e.g. "Action" with a tech tree path, "Walk", "Kill", "AddPassenger"); object, position and extra parameters as the command needs. |
| `bool FindBuildPosition(ref CAiPointList po_xrBuildPositions, CAiArea p_xArea, string p_sBuildObject, vec3 p_kvrBuildNearPos, ref vec3 p_rvRot, bool p_bIsCoastal, bool p_bCheckNearestPositionFirst, int p_iOutpostId)` | Finds positions where a building can be placed (in an area / near a position, coastal, outpost); fills the list and the rotation. |
| `int FindObjInOutpost(ref CAiObjWrap p_xrObj)` | The outpost an object belongs to. |
| `^CAiWallDef FindWallNear(string p_ksrWallClassName, int p_iPlayerId, vec3 p_kvrPlace, real p_fMinDist, real p_fMaxDist, ref vec3 po_vrStart, ref vec3 po_vrEnd)` | Finds a wall of a class of a player near a place; returns its definition and start / end. |
| `bool GateClassNameExists(string p_ksrClass)` | True if a gate class exists for the tribe. |
| `ref CAiMaps GetAiMaps()` | The player's AI maps. |
| `string GetAiStringEvt()` | The next text event for the AI (from CAiInterface.OnAiStringEvt / chat). |
| `bool GetBestHolePoint(vec3 p_kvrStart, vec3 p_kvrEnd, ref vec3 po_kvrPos)` | Best place for a hole (gate) in a wall between two points. |
| `^CAiBrain GetBrain()` | The brain. |
| `int GetDifficulty()` | The AI difficulty. |
| `int GetDiplomacyMyOpinion(int p_iOwner)` | The AI's opinion of a player (diplomacy). |
| `int GetDiplomacyTheirOpinion(int p_iOwner)` | A player's opinion of the AI. |
| `int GetDynamicIslandIdForChar(vec3 p_vrPos)` | The island of a position for walking units (current walls / gates). |
| `^CAiMap GetEnemyMap(int p_iPlayerID)` | The enemy map of a player. |
| `^CAiWallDef GetFinishedWall(int p_iIndex)` | The i-th finished wall. |
| `int GetFinishedWallCount()` | Number of finished walls. |
| `bool GetFirstValidGatePoint(string p_ksrClass, ^CAiWallDef p_pxWallDef, ref vec3 po_kvrPos, ref int po_iDirection)` | First place on a wall where a gate of the class fits. |
| `bool GetFixedPosLand(ref vec3 po_rvPos)` | A fixed landing position (map setting). |
| `bool GetFOWEnabled()` | True if fog of war is on. |
| `bool GetGameOver()` | True when the game is over. |
| `CPropDB GetGenericData()` | The level's GenericData. |
| `ref CAiMaps GetGlobalAiMaps()` | The global AI maps. |
| `bool GetHarbour()` | True if the map allows harbours. |
| `bool GetHuntAnimal()` | True if hunting is useful on the map. |
| `int GetIslandId(int p_iIdx)` | Id of the i-th island. |
| `bool GetKOTHRegions(ref CStringArray po_kxrKOTHRegions)` | The King of the Hill regions. |
| `string GetLevelName()` | Level name. |
| `int GetLevelUpScalpCost(int p_iTargetLevel)` | Skulls needed to level up to a level. |
| `string GetMapName()` | Map name. |
| `int GetMapType()` | Map type. |
| `bool GetMapWarpgate()` | True if the map has a warp gate. |
| `bool GetMarketplace()` | True if the map allows marketplaces. |
| `static int GetMaxFixedBlockerNum()` | Maximum number of fixed blockers. |
| `int GetMinExperience(int p_iTargetLevel)` | Experience needed for a level. |
| `bool GetMultimap()` | True on a multiplayer map: Base/MapType of the level is "multiplayer" (a missing MapType counts as singleplayer) (exe, see the map type scan). |
| `int GetNumPlayers()` | Number of players. |
| `int GetNumResource(int p_iResIndex)` | Amount of a resource of the player. |
| `bool GetObjectGroupInArea(int p_iOwner, CAiArea p_xArea, bool p_bUnits, bool p_bShips, bool p_bBuildings, bool p_bWalls, ref CAiObjWrapList po_xrObjs)` | Objects of an owner in an area (units, ships, buildings, walls). |
| `ref CAiOutpost GetOutpost(int p_iOutpostId)` | Outpost by id. |
| `^CAiMap GetPassabilityMap()` | The passability map. |
| `int GetPBCredits()` | Point-buy credits. |
| `real GetPlayerAttackFactor()` | Attack factor of the player. |
| `real GetPlayerDefenseFactor()` | Defense factor of the player. |
| `ref CAiPlayerShoreInfo GetPlayerShoreInfo(int p_iOwner)` | Shore information of a player. |
| `int GetPlayerTeam(int p_iOwner)` | Team of a player. |
| `bool GetPossibleAtkOutpostPosition(ref vec3 po_rvPos)` | A possible position for an attack outpost. |
| `^CAiPyramid GetPyramid()` | The pyramid. |
| `bool GetRegionBoundary(string p_ksrRegionName, ref CAiPointList po_xrAreas)` | The boundary of a map region. |
| `bool GetRegionBounds(string p_ksrRegionName, ref vec3 po_vrCorner0, ref vec3 po_vrCorner1)` | The corners of a region. |
| `bool GetRegionCenter(string p_ksrRegionName, ref vec3 po_vrCenter)` | The centre of a region. |
| `string GetResourceName(int p_iIdx)` | Name of a resource index. |
| `string GetResourceType(int p_iIdx)` | Type of a resource index. |
| `bool GetShipBoardingPos(vec3 p_krvPassengerStart, vec3 p_krvShipStart, ref vec3 po_rvMeetingPos)` | Where passengers and a ship meet. |
| `bool GetShipLandingPos(int p_iOwner, ref vec3 po_rvLandingos, ref int po_irIslandID)` | A landing position on the coast of an owner (and its island). |
| `vec3 GetStartLocation()` | Start location of the player. |
| `ref CAiTechTree GetTechTree()` | The tech tree. |
| `real GetTimeLeft(string p_ksrTimerType, int p_iPlayerID)` | Time left of a game timer (e.g. a game mode timer) for a player. |
| `int GetUnitLimit(int p_iLevel)` | Unit limit of a level. |
| `vec3 GetUnitPos(int p_iHandle)` | Position of an object handle. |
| `string GetUrsRelPath()` | Relative path of the scripts. |
| `ref CAiWallPlacer GetWallPlacer()` | The wall planner. |
| `bool GetWalls()` | True if walls are allowed. |
| `bool GetWarpGate()` | True if a warp gate exists. |
| `bool GetWatermap()` | True if the map is a water map. |
| `bool GiveResourcesTo(int p_iPlayerId, int p_iFood, int p_iWood, int p_iStone, int p_iIron)` | Gives resources to another player (tribute). |
| `bool HasRider(int p_iHandle)` | True if the animal has a rider. |
| `bool IsBuildActionVisibleInTechtree(CAiObjWrap p_xrObj)` | True if the build action of the object is visible. |
| `bool IsEnclosed(CAiObjWrap p_krxUnit)` | True if a unit is enclosed (cannot get out). |
| `bool IsEnemy(int p_iPlayerId)` | True if a player is an enemy. |
| `bool IsGameOver(bool p_bGameOver)` | Sets / asks the game-over state. |
| `bool IsPassable(vec3 p_krvPos)` | True if a position is passable. |
| `int NumIslandIds()` | Number of islands. |
| `int NumOutposts()` | Number of outposts. |
| `bool PlaceGate(CAiObjWrapList p_kxrWorkers, string p_ksrClass, vec3 p_kvrPos, int p_iDir)` | Orders workers to build a gate. |
| `bool PlaceObj(string p_ksrClass, vec3 p_kvrPos, vec3 p_kvrRot, CAiObjWrapList p_kxrWorkers)` | Orders workers to build an object (class, position, rotation). |
| `void ProcessPathPossibleAtkOutpostPositions(CAiPathPtr p_pxPath, vec3 p_kvrPosEnd)` | Looks for attack-outpost positions along a path. |
| `bool RemoveCheckpoint(^CAiTask p_pxTask, int p_iId)` | Removes a checkpoint of a task. |
| `bool RemoveCheckpoints(^CAiTask p_pxTask)` | Removes all checkpoints of a task. |
| `bool RemoveObjInOutposts(ref CAiObjWrap p_xrObj)` | Removes an object from the outposts. |
| `string ResourceNameFromResourceType(string p_ksrResType)` | Resource name of a type. |
| `string ResourceTypeFromResourceName(string p_ksrResName)` | Resource type of a name. |
| `string SelectBestProdUnit()` | The best unit class to produce. |
| `void SendChatMsg(string p_ksrMsg, int p_iTimeOut, vec3 p_krvPos, int p_iPlayerID)` | Sends a chat message / map ping to a player. |
| `bool SetAggroState(CAiObjWrapList p_kxrUnits, int p_iState)` | Sets the aggression state of units. |
| `void SetDiplomacyOpinion(int p_iOwner, int p_iOpinion)` | Sets the opinion of a player. |
| `void SetPlayerAttackFactor(real p_fVal)` | Sets the attack factor. |
| `void SetPlayerDefenseFactor(real p_fVal)` | Sets the defense factor. |
| `void SetPyramid(^CAiPyramid p_pxPyramid)` | Sets the pyramid. |
| `bool SpawnResources(int p_iFood, int p_iWood, int p_iStone, int p_iIron)` | Adds resources to the player (AI cheat, e.g. campaign gifts). |
| `bool Subscribe(int p_iPlayerID, ?sink p_pxSink)` | Registers an event sink for a player. |
| `bool Transfer(ref CAiObjWrapList p_xrOWL, int p_iSrcOPId, int p_iDstOPId)`<br>`bool Transfer(ref CAiObjWrap p_xrOW, int p_iSrcOPId, int p_iDstOPId)` | Moves units from one outpost to another (bookkeeping). |
| `void Unsubscribe(int p_iPlayerID, ?sink p_pxSink)` | Removes an event sink. |
| `bool ValidateGateBuildPosition(string p_ksrClass, vec3 p_kvrPos, ref int po_iDirection)` | True if a gate fits at the position; returns its direction. |
| `bool WallClassNameExists(string p_ksrClass)` | True if a wall class exists. |


### CAiShoreInfo

Shore information of one coast: distance, landing and shore position, mine positions.


| Function | Description |
|---|---|
| `^CAiMinePos GetMinePos(int p_iIndex)` | The i-th mine position. |
| `int NumMinePos()` | Number of mine positions. |


### CAiSolution

One way to produce something in the tech tree: what it needs (required / optional needs), what it results in, its cost, duration and the game command that starts it.


| Function | Description |
|---|---|
| `void AddOptional(CAiNeedPtr p_kpxNeed)` | Adds an optional need. |
| `void AddRequired(CAiNeedPtr p_kpxNeed)` | Adds a required need. |
| `void AddResult(^CAiNodeInstance p_kpxResult)` | Adds a node instance this solution produces. |
| `real ComputeCost(int p_iAllowedRecursionDepth)` | Computes the cost (resources, time, risk via the cost function), following needs p_iAllowedRecursionDepth levels deep. |
| `void DebugDump()` | Writes the solution to the log. |
| `void DecreaseCostModifier(real p_fDiff)` | Lowers the cost modifier (makes the solution more attractive). |
| `string GetAdditionalAttribs()` | Extra attributes for the game command. |
| `real GetCostCached()` | The last computed cost. |
| `real GetCostLocal()` | The own cost (without needs). |
| `real GetCostModifier()` | The cost modifier. |
| `int GetDuration()` | Duration of the action. |
| `string GetGPCmd()` | The game command that starts the solution (e.g. "Action"). |
| `int GetObject()` | The object (handle) the command works on. |
| `CAiNeedPtr GetOptional(int p_iNeedIdx)` | The i-th optional need. |
| `CAiNeedPtr GetRequired(int p_iNeedIdx)` | The i-th required need. |
| `^CAiNodeInstance GetResult(int p_iIdx)` | The i-th result. |
| `int GetSubject()` | The subject (handle) that executes the command. |
| `string GetTaskName()` | Name of the task class that carries the solution out. |
| `string GetTTPath()` | The tech tree path of the action. |
| `void IncreaseCostModifier(real p_fDiff)` | Raises the cost modifier. |
| `bool IsBuildSolution()` | True if the solution builds a building. |
| `bool IsPartPossible(int p_iIdx)` | True if the i-th required need can be met now. |
| `bool IsPartPotentiallyPossible(int p_iIdx)` | True if the i-th required need can be met at some point. |
| `bool IsPossible()` | True if all required needs can be met now. |
| `bool IsPotentiallyPossible()` | True if the solution can be done at some point (all needs reachable). |
| `bool IsResultPending()` | True if the result is being produced. |
| `bool IsResultPossible()` | True if the result may exist (limits). |
| `bool IsVisible()` | True if the action is visible in the tech tree. |
| `int NumOptional()` | Number of optional needs. |
| `int NumRequired()` | Number of required needs. |
| `int NumResults()` | Number of results. |
| `void OnFinished(bool p_bSuccess)` | Called when the solution finished (successfully or not). |
| `void ResetCostModifier()` | Resets the cost modifier. |
| `void SetAdditionalAttribs(string p_ksrAdditionalAttribs)` | Sets extra attributes for the game command. |
| `void SetCostLocal(real p_fCost)` | Sets the own cost. |
| `void SetDuration(int p_iDuration)` | Sets the duration. |
| `void SetGPCmd(string p_ksrGPCmd)` | Sets the game command. |
| `void SetObject(int p_iObject)` | Sets the object. |
| `void SetSubject(int p_iSubject)` | Sets the subject. |
| `void SetTaskName(string p_ksrTaskName)` | Sets the task class name. |
| `void SetVisible(bool p_bVisible)` | Sets the visibility. |


### CAiSolutionArray

A list of ^CAiSolution.


| Function | Description |
|---|---|
| `int AddEntry(^CAiSolution p_pxNew)` | Appends; returns the index. |
| `void Clear()` | Empties the list. |
| `bool CopyFrom(CAiSolutionArray p_kxrOther)` | Copies another list. |
| `void DeleteEntry(^CAiSolution p_pxSol)`<br>`void DeleteEntry(int p_iIdx)` | Removes a solution or the entry at an index. |
| `int FindEntry(^CAiSolution p_pxSol)` | Index, -1 if missing. |
| `^CAiSolution GetAt(int p_iIdx)` | Entry at an index. |
| `int NumEntries()` | Number of entries. |


### CAiTask

An AI task: a concrete job of a goal (build squad, harvest, scout …). Scripts derive tasks from it. A task has a state (TS_*), can allocate units and gets events (allocation, checkpoints, timeout, requests).


| Function | Description |
|---|---|
| `bool Abort()` | Aborts the task (state TS_Aborted). |
| `real CalculateStartCost()` | Cost to start the task (override it). |
| `void EvtAllocationComplete(^CAiAllocation p_pxAllocation)` | Called when the units for the task were allocated (override it). |
| `void EvtAllocationDestroyed(^CAiAllocation p_pxAllocation, int p_iUnitHandle)` | Called when an allocated unit was lost (override it). |
| `void EvtAllocationFailed(^CAiAllocation p_pxAllocation)` | Called when the allocation failed (override it). |
| `void EvtCheckpointReached(int p_iCheckpointId, int p_iObjHandle)` | Called when a unit reached a checkpoint (CAiSensor.AddCheckpoint). |
| `void EvtCheckpointTimeout(int p_iCheckpointId)` | Called when a checkpoint was not reached in time. |
| `void EvtRequestAccepted(^CAiRequestInfo p_pxRequest)` | Called when a request of the task was accepted. |
| `void EvtRequestFailed(^CAiRequestInfo p_pxRequest)` | Called when a request failed. |
| `void EvtRequestRejected(^CAiRequestInfo p_pxRequest)` | Called when a request was rejected. |
| `void EvtRequestSucceeded(^CAiRequestInfo p_pxRequest)` | Called when a request succeeded. |
| `void EvtTimeOut()` | Called by the engine when the task timer (SetTimer / Init with timeout) has run out. The engine calls it again every AI update while the counter stays at 0, so end the task in it (Abort, SetCompleted …) (exe). |
| `void ForceCompleted()` | Sets the task to completed. |
| `^CAiAllocationMgr GetAiAllocationMgr()` | The brain's allocation manager. |
| `^CAiBrain GetAiBrain()` | The brain. |
| `^CAiSensor GetAiSensor()` | The sensor. |
| `^CAiTechTree GetAiTechTree()` | The tech tree. |
| `^CAiAllocation GetAllocation()` | The current allocation. |
| `bitset GetCurrentState()` | The state (TS_Invalid, TS_Init, TS_Start, TS_WaitingForResources, TS_Running, TS_Completed, TS_NotPossible, TS_Aborted). |
| `string GetCurrentStateName()` | The state as text. |
| `string GetDbgPtrStr()` | Pointer as text (debugging). |
| `^CAiGoal GetGoal()` | The goal of the task. |
| `CAiTaskHndl GetHandle()` | A safe handle to the task. |
| `real GetPriority()` | Priority. |
| `real GetProductionCost()` | Production cost. |
| `real GetProductionSpeed()` | Production speed. |
| `^CAiSensor GetSensor()` | The sensor. |
| `^CAiSolution GetSolution()` | The solution the task carries out. |
| `int GetThinkWait()` | The think wait. |
| `void Init(^CAiGoal p_pxGoal)`<br>`void Init(^CAiGoal p_pxGoal, int p_iTimeout)` | Initialises the task for a goal (optionally with a timeout, as SetTimer). |
| `bool IsAborted()` | State is TS_Aborted. |
| `bool IsCompleted()` | State is TS_Completed. |
| `bool IsInitState()` | State is TS_Init. |
| `bool IsNotPossible()` | State is TS_NotPossible. |
| `bool IsRunning()` | State is TS_Running. |
| `bool IsStartState()` | State is TS_Start. |
| `bool IsWaitingForResources()` | State is TS_WaitingForResources. |
| `void Load(^CUOFReaderNode p_pxReader)` | Loads the task. |
| `void LoadData(^CUOFReaderNode p_pxReaderNode)` | Loads the task data. |
| `void OnUnitAdded(CAiObjWrap p_kxrOW, ^CAiNodeInstance p_pxInst)` | Called when a new unit of the player appears. |
| `void OnUserInteraction(CAiObjWrap p_kxrObj)` | Called when a human gives an order to one of its units. |
| `void RemoveAllRequests()` | Withdraws all requests of the task. |
| `void Save(^CUOFWriterNode p_pxWriter)` | Saves the task. |
| `bool SetCompleted()` | Sets the state to TS_Completed. |
| `void SetImpossible()` | Sets the state to TS_NotPossible. |
| `void SetPriority(real p_fPriority)` | Sets the priority. |
| `void SetRequesterFor(^CAiRequestInfo p_pxInfo)` | Makes the task the requester of a request. |
| `void SetRunning()` | Sets the state to TS_Running. |
| `void SetSolution(^CAiSolution p_pxSolution)` | Sets the solution. |
| `void SetStarted()` | Sets the state to TS_Start. |
| `void SetThinkWait(int p_iThinkWait)` | How often the engine calls the task's Think: every p_iThinkWait+1 AI updates (one AI update = one server tick (0.2 s of game time)); 0 = every update. Only while the task has been started (exe). |
| `void SetTimer(int p_iTimer)` | Sets the task timeout in seconds: the engine stores p_iTimer x 5, i.e. AI updates of 0.2 s (exe). When it has run out, EvtTimeOut is called. Completing, aborting or SetImpossible clear the timer (exe). |
| `void Shut()` | Shuts the task down. |
| `bool Start()` | Starts the task. |
| `void Think()` | Called by the engine every ThinkWait+1 AI updates while the task is started (exe). |
| `bool TryAllocate(^CAiSolution p_pxSolution, int p_iOutpostId, int p_iNumRetries, bool p_bCreateOnFail)`<br>`bool TryAllocate(^CAiSolution p_pxSolution, int p_iOutpostId, int p_iNumRetries, bool p_bCreateOnFail, bool p_bDontAddFailed)`<br>`bool TryAllocate(^CAiSolution p_pxSolution, int p_iOutpostId, int p_iNumRetries)`<br>`bool TryAllocate(^CAiSolution p_pxSolution, int p_iOutpostId, int p_iNumRetries, bool p_bCreateOnFail, bool p_bDontAddFailed, bool p_bCheckCanAlloc)` | Asks the allocation manager for the units of a solution (see CAiAllocationMgr.QueueAllocation); the result comes as EvtAllocationComplete / EvtAllocationFailed. |


### CAiTaskHndl

A safe handle to a task.


| Function | Description |
|---|---|
| `void Clear()` | Empties the handle. |
| `void DoKArc(ref CArc arc)` | Saves / loads the handle. |
| `^CAiTask GetAiTask()` | The task, null if it no longer exists. |
| `bool op_Equal(CAiTaskHndl p_krxOther)` | Same task? |
| `bool op_Greater(CAiTaskHndl p_krxOther)` | Ordering (for sorting). |


### CAiTaskList

A list of ^CAiTask.


| Function | Description |
|---|---|
| `void Add(^CAiTask p_pxTask)` | Appends a task. |
| `void Clear()` | Empties it. |
| `int NumEntries()` | Number of tasks. |
| `^CAiTask op_Index(int p_iIndex)` | list[i] |


### CAiTechTree

The AI's view of its tech tree: node instances by path or name, solutions, value tables.


| Function | Description |
|---|---|
| `bool AddCharNIs(CAiNeedPtr p_pxNeed, string p_ksrCaste, int p_iLevel, bool p_bNormalChars, bool p_bSpecialChars)` | Adds the character node instances of a caste and level to a need. |
| `bool AddCharNIsByClassName(CAiNeedPtr p_pxNeed, string p_ksrClassName, int p_iLevel)` | Adds the character node instances of a class and level to a need. |
| `bool AddNIsByClassName(CAiNeedPtr p_pxNeed, string p_ksrClassName)` | Adds the node instances of a class to a need. |
| `^CAiNodeInstance CheckObjOccurance(ref CAiObjWrap p_xrOW, ref int po_iUnlockedCount, ref int po_iActualObjCount)` | The node instance of an object, with its free and actual counts. |
| `void DeleteSolution(^CAiSolution p_pxSolution)` | Deletes a solution. |
| `^CAiNodeInstance FindExistingNodeInstance(ref CAiObjWrap p_xrOW)` | The existing node instance of an object. |
| `^CAiNodeInstance FindNodeInstance(ref CAiObjWrap p_xrOW)` | The node instance of an object. |
| `^CAiNodeInstance FindOwningNodeInstance(ref CAiObjWrap p_xrOW)` | The node instance that owns an object. |
| `int GetAllNodeInstanceCount(string p_ksrPath)` | Number of node instances below a path. |
| `^CAiNodeInstance GetNodeInstance(string p_ksrPath, CAiAttribs p_kxrFlags)` | The node instance at a tech tree path (with flags). |
| `^CAiNodeInstance GetNodeInstanceByIndex(int p_iIdx)` | The i-th node instance. |
| `^CAiNodeInstance GetNodeInstanceFromPartialName(string p_ksrName)`<br>`^CAiNodeInstance GetNodeInstanceFromPartialName(string p_ksrName, string p_ksrObjFlag)`<br>`^CAiNodeInstance GetNodeInstanceFromPartialName(string p_ksrName, CAiAttribs p_kxrAttribs)`<br>`bool GetNodeInstanceFromPartialName(string p_ksrName, CAiNeedPtr po_pxNeed)`<br>`bool GetNodeInstanceFromPartialName(string p_ksrName, CStringArray p_kasrAttribKeys, CAiNeedPtr po_pxNeed)` | Finds a node instance by part of its name (e.g. a class name), optionally with an object flag or attributes; or fills a need. |
| `int GetNumAllNodeInstances()` | Number of node instances. |
| `^CAiSensor GetSensor()` | The sensor. |
| `string GetTribe()` | The tribe. |
| `bool LoadValueTable(string p_sTablePath)` | Loads a value table (army solutions, e.g. Ai/settings/<tribe>/<behavior>.txt). |
| `^CAiSolution MakeDefinedSolution(string p_ksrSolutionGroupName, real p_fPrio, real p_fCount)` | Makes a solution from a group of the value table (an army such as "SuicideAttack_2"), with priority and count factor. |
| `bool QueryDropsiteNIs(ref CAiNeed po_xrDropSiteNeed, string p_ksrDropsite)` | Fills a need with the drop sites of a resource. |
| `void SetSensor(^CAiSensor p_pxSensor)` | Sets the sensor. |


### CAiTransferInfo

*Inherits CAiRequestInfo.*

A transfer request (inherits CAiRequestInfo): move units to another island / outpost.


| Function | Description |
|---|---|
| `void CopyFrom(^CAiTransferInfo p_kpxOther)` | Copies another transfer info. |
| `int GetEnemyOwner()` | Enemy player at the destination. |
| `int GetIslandID()` | Destination island. |
| `int GetOwner()` | Owner of the units. |
| `vec3 GetPos()` | Destination. |
| `ref CAiObjWrapList GetTargets()` | Units to transfer. |
| `void SetEnemyOwner(int p_iOwner)` | Sets the enemy player. |
| `void SetIslandID(int p_iIslandID)` | Sets the destination island. |
| `void SetOwner(int p_iOwner)` | Sets the owner. |
| `void SetPos(vec3 p_kvrPos)` | Sets the destination. |


### CAiWallDef

A wall line the AI plans or builds (start / end points, gates).


| Function | Description |
|---|---|
| `void AddGate(CAiObjWrap p_krxGate)` | Adds a gate to the wall. |
| `void Dump()` | Writes the wall to the log (debugging). |
| `vec3 GetCurrentEnd()` | End of the part being built now. |
| `vec3 GetCurrentStart()` | Start of the part being built now. |
| `vec3 GetEnd()` | End point of the wall line. |
| `int GetGUID()` | Id of the wall. |
| `int GetPossibleTileCount()` | Number of wall pieces the line can have. |
| `vec3 GetStart()` | Start point. |
| `int GetTileCount()` | Number of wall pieces built. |
| `int NumGates()` | Number of gates. |
| `void Restart()` | Starts building the line again from the beginning. |
| `void SetCurrentEnd(vec3 p_kvrNewCurEnd)` | Sets the end of the part to build. |
| `void SetCurrentStart(vec3 p_kvrNewCurStart)` | Sets the start of the part to build. |


### CAiWallPlacer

Plans the AI's walls and holes (gates) in them.


| Function | Description |
|---|---|
| `void CalcPathMap()` | Recomputes the path map used for wall planning. |
| `bool CanBuildWall()` | True if walls can be built. |
| `void Dump()` | Writes the planner to the log. |
| `bool NeedHoles(vec3 p_vPosition)` | True if the wall near the position needs a hole (gate). |
| `void OnTreeRemoved(int p_iX, int p_iY)` | Called when a tree at (x, y) was removed. |
| `void OnWallCompleted(int p_iWallID)` | Called when a wall was completed. |
| `int PutHoleInWall(vec3 p_vPosition)` | Makes a hole (gate place) in the wall at the position. |
| `void Update()` | Updates the planner. |
| `bool WallOverride()` | True if the wall planning is overridden. |


### CAiWrap

Static access to the AI system (brains of the players, global AI settings).


| Function | Description |
|---|---|
| `static void CreateAllocationTest()` | Debug test of the allocation system. |
| `static bool CreateBrainForPlayer(int p_iPlayerId, string p_sType, int p_iLevel)` | Creates a brain (AI) of a type and level for a player. |
| `static ^CAiBrain GetBrain(int p_iPlayerId)` | The brain of a player; null for a human player. |
| `static string GetGlobalAiSetting(string p_krsName, string p_krsDefault)` | A global AI setting (with a default). |


### CUOFReaderNode

A chunk of a save game being read (Load).


| Function | Description |
|---|---|
| `ref CArc GetArc()` | The archive to read data from (<<). |
| `int GetCntSubChunks()` | Number of sub-chunks. |
| `^CUOFReaderNode GetSubChunk(int p_iIndex)` | The i-th sub-chunk. |
| `CFourCC GetType()` | Chunk type. |
| `int GetVersion()` | Chunk version. |


### CUOFWriterNode

A chunk of a save game being written (Save).


| Function | Description |
|---|---|
| `^CUOFWriterNode AddSubChunk()`<br>`^CUOFWriterNode AddSubChunk(CFourCC p_kxrType, int p_iVersion)` | Adds a sub-chunk (type and version) and returns it; write into its GetArc() and Close() it. |
| `void Close()` | Finishes the chunk. |
| `ref CArc GetArc()` | The archive to write data into (<<). |
| `CFourCC GetType()` | Chunk type. |
| `void SetType(CFourCC p_kxrType)` | Sets the chunk type. |
| `void SetVersion(int p_iVersion)` | Sets the chunk version. |


### IAiMgr

The AI manager interface of the game script (called when the level is loaded and brains are created).


| Function | Description |
|---|---|
| `void Init()` | Called once when the AI system starts. |
| `void OnAiBrainCreated(int p_iIndex)` | Called when the brain of player p_iIndex was created. |
| `void OnLevelLoaded()` | Called when the level is loaded. |
| `void Shut()` | Called when the AI system shuts down. |


### IAiModuleArea

*Inherits CAiModule.*

Interface of the area module (exploration and transfer requests).


| Function | Description |
|---|---|
| `static ^CAiTransferInfo CreateTransferInfo()` | Creates a transfer info. |
| `static void DeleteTransferInfo(^CAiTransferInfo p_pxTI)` | Deletes a transfer info. |
| `^CAiExplorationInfo GetTopRequestedExploration()` | The top exploration request. |
| `^CAiTransferInfo GetTopRequestedTransfer()` | The top transfer request. |
| `void RemoveTopRequestedExploration()` | Removes it. |
| `void RemoveTopRequestedTransfer()` | Removes it. |
| `bool RequestExploration(^CAiExplorationInfo p_pxInfo)` | Requests exploration. |
| `bool RequestTransfer(^CAiTransferInfo p_pxInfo)` | Requests a transfer. |


### IAiModuleControl

*Inherits CAiModule.*

Interface of the control module (strategy).


| Function | Description |
|---|---|
| `ref string GetCurrentStrategy()` | The current strategy name. |
| `void OnCreatePointBuyPreset(ref string po_srAiPresetPath)` | Called to choose the AI point-buy preset; returns its path. |
| `void SetCurrentStrategy(string p_sStrategy)` | Sets the strategy. |


### IAiModuleDefense

*Inherits CAiModule.*

Interface of the defense module (defense requests).


| Function | Description |
|---|---|
| `^CAiDefenseInfo GetTopRequestedDefense()` | The top defense request. |
| `void RemoveTopRequestedDefense()` | Removes it. |
| `bool RequestDefense(^CAiDefenseInfo p_pxInfo)` | Requests defense. |


### IAiModuleEconomy

*Inherits CAiModule.*

Interface of the economy module (constructions, production).


| Function | Description |
|---|---|
| `int ExternalGetNumRequestedConstructions()` | Number of construction requests from other modules. |
| `CAiConstructionInfoPtr ExternalGetTopRequestedConstruction()` | The top construction request from other modules. |
| `void ExternalRemoveTopRequestedConstruction()` | Removes the top external request. |
| `bool ExternalRequestConstruction(CAiConstructionInfoPtr p_pxCInfo)` | Another module asks the economy to build something. |
| `bool FillNeed(CAiNeedPtr po_pxNeed, string p_ksrClassName, int p_iNumber)` | Fills a need with the node instances of a class name and the number wanted. |
| `bool GetConstructionFinished()` | True if the requested construction is finished. |
| `real GetTotalProductionSpeed()` | The total production speed. |
| `int InternalGetNumRequestedConstructions()` | Number of own construction requests. |
| `CAiConstructionInfoPtr InternalGetTopRequestedConstruction()` | The top own request. |
| `void InternalRemoveTopRequestedConstruction()` | Removes the top own request. |
| `bool InternalRequestConstruction(CAiConstructionInfoPtr p_pxCInfo)` | The economy asks itself to build something. |
| `bool IsNodeInstanceQed(^CAiNodeInstance p_pxNI, int p_iOutPostID)`<br>`bool IsNodeInstanceQed(^CAiNodeInstance p_pxNI)` | True if the node instance is queued for production (optionally in an outpost). |
| `void SetConstructionFinished(bool p_bFinished)` | See GetConstructionFinished. |
| `void SetTotalProductionSpeed(real p_fSpeed)` | Sets the total production speed. |


### IAiModuleFight

*Inherits CAiModule.*

Interface of the fight module (attack requests).


| Function | Description |
|---|---|
| `real GetGroupStrength(ref CAiObjWrapList p_rxGroup)` | Strength of a group of units. |
| `^CAiAttackInfo GetTopRequestedAttack()` | The top attack request. |
| `real GetUnitStrength(ref CAiObjWrap p_rxUnit, bool p_bOwn)` | Strength of a unit (p_bOwn: as own unit). |
| `void RemoveTopRequestedAttack()` | Removes the top attack request. |
| `bool RequestAttack(^CAiAttackInfo p_pxInfo)` | Requests an attack. |
| `bool SetCustomAttack(int p_iPlayerID, string p_ksrCustomAttack)` | Scripted attack from a trigger (AIFT with custom_attack): CAiInterface.SetCustomAttack ends here (the fight module script parses the text). |
