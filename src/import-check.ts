import * as path from "node:path";
import { Project, type SourceFile, type ImportDeclaration as TsImport } from "ts-morph";
import type {
  Workspace,
  LoadedCompound,
  Diagnostic,
} from "./types.js";

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function analyzeImports(
  workspace: Workspace,
  compounds: LoadedCompound[],
): Diagnostic[] {
  const diags: Diagnostic[] = [];

  // Build lookup structures
  const compoundMap = new Map<string, LoadedCompound>();
  for (const c of compounds) compoundMap.set(c.manifest.compound, c);

  // Map absolute file path → { compound, role }
  const fileIndex = new Map<string, { compound: string; role: string }>();
  for (const c of compounds) {
    for (const u of c.manifest.units ?? []) {
      const abs = path.resolve(c.dir, u.file);
      fileIndex.set(abs, { compound: c.manifest.compound, role: u.role });
    }
  }

  // Map compound name → absolute dir
  const compoundDirs = new Map<string, { dir: string; compound: LoadedCompound }>();
  for (const c of compounds) {
    compoundDirs.set(c.manifest.compound, { dir: c.dir, compound: c });
  }

  // Implicit solvents
  const implicitNames = new Set<string>();
  for (const c of compounds) {
    const typeDef = workspace.compound_types?.[c.manifest.type ?? "compound"];
    if (typeDef?.implicit) implicitNames.add(c.manifest.compound);
  }

  // Collect all .ts unit files to analyze
  const filesToAnalyze: { abs: string; compound: LoadedCompound }[] = [];
  for (const c of compounds) {
    for (const u of c.manifest.units ?? []) {
      const abs = path.resolve(c.dir, u.file);
      filesToAnalyze.push({ abs, compound: c });
    }
  }

  if (filesToAnalyze.length === 0) return diags;

  // Create ts-morph project
  const project = new Project({
    compilerOptions: { allowJs: true, noEmit: true },
    skipAddingFilesFromTsConfig: true,
  });

  for (const { abs } of filesToAnalyze) {
    try {
      project.addSourceFileAtPath(abs);
    } catch {
      // File may not exist yet — skip
    }
  }

  // Analyze each file
  for (const { abs, compound: srcCompound } of filesToAnalyze) {
    const sourceFile = project.getSourceFile(abs);
    if (!sourceFile) continue;

    const srcInfo = fileIndex.get(abs);
    if (!srcInfo) continue;

    const srcRole = srcInfo.role;
    const allowedRoles = workspace.bonds[srcRole];

    const tsImports = sourceFile.getImportDeclarations();

    for (const tsImport of tsImports) {
      const moduleSpec = tsImport.getModuleSpecifierValue();

      // Skip bare/package imports (node_modules)
      if (!moduleSpec.startsWith(".") && !moduleSpec.startsWith("/")) continue;

      // Resolve to absolute path
      const resolved = resolveModulePath(abs, moduleSpec);
      if (!resolved) continue;

      const targetInfo = fileIndex.get(resolved);
      if (!targetInfo) continue; // Not a known chem unit (external lib, etc.)

      const targetCompound = targetInfo.compound;
      const targetRole = targetInfo.role;

      // --- Check 1: Bond rules ---
      if (allowedRoles && !allowedRoles.includes(targetRole)) {
        diags.push({
          level: "error",
          check: "import-bonds",
          compound: srcCompound.manifest.compound,
          message: `${path.basename(abs)}: ${srcRole} imports ${targetRole} "${getImportedNames(tsImport)}" — bond violation`,
          hint: `${srcRole} can only import from [${allowedRoles.join(", ")}]`,
        });
      }

      // --- Check 2: Cross-compound through public surface ---
      if (targetCompound !== srcCompound.manifest.compound) {
        const crossRule = workspace.rules?.cross_compound_imports ?? "public_only";

        if (crossRule === "public_only") {
          const surfaceFile = workspace.rules?.public_surface ?? "public.ts";
          const targetC = compoundMap.get(targetCompound);
          if (targetC) {
            const surfaceAbs = path.resolve(targetC.dir, surfaceFile);
            // The resolved import should point to the public surface, not an internal file
            if (resolved !== surfaceAbs) {
              // Check if the import is from an allowed compound
              const isImported = (srcCompound.manifest.imports ?? []).some(
                (i) => i.compound === targetCompound,
              );
              const isImplicit = implicitNames.has(targetCompound);

              if (!isImported && !isImplicit) {
                diags.push({
                  level: "error",
                  check: "import-undeclared",
                  compound: srcCompound.manifest.compound,
                  message: `${path.basename(abs)}: imports from "${targetCompound}" but it is not in the imports list`,
                  hint: `Add "- compound: ${targetCompound}" to imports in ${srcCompound.manifest.compound}/compound.yaml`,
                });
              }

              diags.push({
                level: "error",
                check: "import-bypass",
                compound: srcCompound.manifest.compound,
                message: `${path.basename(abs)}: imports directly from "${targetCompound}" internal file instead of ${surfaceFile}`,
                hint: `Import from "${targetCompound}/${surfaceFile}" instead`,
              });
            }
          }
        }
      }
    }
  }

  return diags;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function resolveModulePath(
  fromFile: string,
  moduleSpec: string,
): string | undefined {
  const dir = path.dirname(fromFile);
  const base = path.resolve(dir, moduleSpec);

  // Try exact, .ts, /index.ts
  const candidates = [
    base,
    base + ".ts",
    base + ".tsx",
    path.join(base, "index.ts"),
  ];

  for (const c of candidates) {
    // We check against the file index, not disk — faster and works even if
    // files don't exist yet
    // But for resolution we just return the normalised path
    // The caller checks fileIndex membership
    if (c.endsWith(".ts") || c.endsWith(".tsx")) return c;
  }

  // Default: assume .ts
  return base + ".ts";
}

function getImportedNames(imp: TsImport): string {
  const named = imp.getNamedImports().map((n) => n.getName());
  const def = imp.getDefaultImport()?.getText();
  const ns = imp.getNamespaceImport();
  const parts = [...(def ? [def] : []), ...named, ...(ns ? [`* as ${ns}`] : [])];
  return parts.join(", ") || "(side-effect)";
}
