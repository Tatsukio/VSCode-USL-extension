// AST for USL.

export interface Range { start: number; end: number; }

export interface TypeRef extends Range {
  kind: 'type';
  isArray: boolean;      // 'array T'
  ptr: number;           // number of '^'
  prefix: string;        // '^', 'array ', 'array ^', '^array ' ... as written
  name: string;          // 'int', 'CFoo', 'CFoo.CBar', 'procref'
  args: TypeRef[];       // procref<...> / generic args
  nameRange: Range;
}

export interface Modifiers { isExport: boolean; isStatic: boolean; }

export interface VarDecl extends Range {
  kind: 'var';
  mods: Modifiers;
  isConst: boolean;
  type: TypeRef;
  name: string;
  nameRange: Range;
  init?: Expr;
  isMember: boolean;
}

export interface Param extends Range { kind: 'param'; isRef: boolean; type: TypeRef; name: string; nameRange: Range; }

export interface ProcDecl extends Range {
  kind: 'proc';
  mods: Modifiers;
  procKind: 'proc' | 'constructor' | 'destructor';
  returnsRef: boolean;
  ret: TypeRef | null;
  name: string;
  nameRange: Range;
  params: Param[];
  body: Stmt[];
  endRange: Range;
  owner?: ClassDecl;
}

export interface ClassDecl extends Range {
  kind: 'class';
  mods: Modifiers;
  name: string;
  nameRange: Range;
  base?: TypeRef;
  members: (VarDecl | ProcDecl | ClassDecl)[];
  outer?: ClassDecl;
  file?: string;
}

export type Stmt =
  | ({ kind: 'local'; decls: VarDecl[] } & Range)
  | ({ kind: 'expr'; expr: Expr } & Range)
  | ({ kind: 'if'; branches: { cond: Expr; body: Stmt[] }[]; elseBody?: Stmt[] } & Range)
  | ({ kind: 'for'; init?: Expr; cond?: Expr; iter?: Expr; body: Stmt[] } & Range)
  | ({ kind: 'while'; cond: Expr; body: Stmt[] } & Range)
  | ({ kind: 'repeat'; body: Stmt[]; cond: Expr } & Range)
  | ({ kind: 'iterloop'; list: Expr; index: Expr; body: Stmt[] } & Range)
  | ({ kind: 'switch'; expr: Expr; cases: { values: Expr[] | null; body: Stmt[]; range: Range }[] } & Range)
  | ({ kind: 'block'; label: string; body: Stmt[] } & Range)
  | ({ kind: 'return'; value?: Expr } & Range)
  | ({ kind: 'break' } & Range)
  | ({ kind: 'continue' } & Range)
  | ({ kind: 'delete'; expr: Expr } & Range)
  | ({ kind: 'empty' } & Range);

export type Expr =
  | ({ kind: 'name'; name: string } & Range)
  | ({ kind: 'this' } & Range)
  | ({ kind: 'super' } & Range)
  | ({ kind: 'null' } & Range)
  | ({ kind: 'lit'; litType: 'int' | 'real' | 'bool' | 'string' | 'char' | 'bitset'; text: string } & Range)
  | ({ kind: 'vector'; items: Expr[]; isColor: boolean } & Range)
  | ({ kind: 'member'; obj: Expr; name: string; nameRange: Range } & Range)
  | ({ kind: 'call'; callee: Expr; args: Expr[] } & Range)
  | ({ kind: 'index'; obj: Expr; index: Expr } & Range)
  | ({ kind: 'deref'; obj: Expr } & Range)
  | ({ kind: 'addr'; obj: Expr } & Range)
  | ({ kind: 'unary'; op: string; arg: Expr } & Range)
  | ({ kind: 'postfix'; op: string; arg: Expr } & Range)
  | ({ kind: 'binary'; op: string; left: Expr; right: Expr } & Range)
  | ({ kind: 'assign'; op: string; target: Expr; value: Expr } & Range)
  | ({ kind: 'cast'; type: TypeRef; arg: Expr } & Range)
  | ({ kind: 'new'; type: TypeRef; args: Expr[] | null } & Range)
  | ({ kind: 'paren'; inner: Expr } & Range)
  | ({ kind: 'error' } & Range);

export interface FileAst {
  classes: ClassDecl[];
  errors: { start: number; end: number; message: string }[];
  warnings: { start: number; end: number; message: string }[];
}
