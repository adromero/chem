# chem

A structural toolkit for chemistry-inspired software architecture.

Chem organizes TypeScript codebases into **compounds** (feature modules) containing **units** (source files) with assigned **roles**. Dependency rules between roles (**bonds**) are enforced statically, keeping architecture decisions explicit and violations catchable before code review.

## Concepts

| Term | Meaning |
|------|---------|
| **Element** | Immutable value object. Depends only on other elements. |
| **Molecule** | Domain state composed of elements and molecules. |
| **Reaction** | Workflow / use case. Orchestrates molecules through interfaces. |
| **Interface** | Contract / port. Defines a capability without implementation. |
| **Adapter** | Implements an interface. The only role that touches the outside world. |
| **Buffer** | Middleware. Wraps reactions for cross-cutting concerns. |

Compounds come in four types:

| Type | Purpose |
|------|---------|
| **Compound** | Standard feature module. |
| **Reagent** | Shared domain building blocks, available to all. |
| **Solvent** | Cross-cutting infrastructure, implicitly available everywhere. |
| **Catalyst** | Composition root. Wires adapters to interfaces. Singleton, cannot be imported. |

## Bond rules

Bonds define what each role is allowed to import:

| Role | Can depend on |
|------|--------------|
| element | element |
| molecule | element, molecule |
| reaction | element, molecule, interface |
| interface | element, molecule |
| adapter | element, molecule, interface, adapter |
| buffer | element, molecule, interface |

Reactions never depend on adapters directly — they depend on interfaces. Adapters are injected at the composition root (catalyst).

## Install

```bash
npm install -g chem
```

Or from source:

```bash
git clone https://github.com/adromero/chem.git
cd chem
npm install && npm run build
npm link
```

## Usage

### Bootstrap a workspace

```bash
chem init myapp
```

Creates `workspace.yaml`, `CLAUDE.md` (architecture reference for AI assistants), and the directory structure.

### Add compounds and units

```bash
chem add compound payments
chem add unit payments element InvoiceId --export
chem add unit payments reaction processPayment --export
chem add unit payments interface PaymentGateway --export
chem add unit payments adapter StripeGateway --implements PaymentGateway
```

### Validate

```bash
chem check workspace.yaml          # Validate manifests and filesystem
chem analyze workspace.yaml        # Check real TypeScript imports against bonds
```

### Visualize

```bash
chem graph workspace.yaml          # Output Mermaid dependency diagram
```

### Reverse-engineer manifests

```bash
chem sync workspace.yaml           # Generate compound.yaml from existing code
```

## Commands

| Command | Description |
|---------|-------------|
| `chem init <name>` | Bootstrap a new workspace |
| `chem add compound <name>` | Create a compound with its manifest |
| `chem add unit <compound> <role> <name>` | Add a unit (`--export`, `--implements <iface>`) |
| `chem check <workspace.yaml>` | Validate manifests and file structure |
| `chem scaffold <workspace.yaml>` | Generate stub files from manifests |
| `chem analyze <workspace.yaml>` | Check TypeScript imports against bond rules |
| `chem graph <workspace.yaml>` | Output Mermaid dependency diagram |
| `chem sync <workspace.yaml>` | Generate manifests from existing code |

## AI integration

Running `chem init` generates a `CLAUDE.md` file containing the full architecture specification, bond rules, decision flowchart, and workflow instructions. Any AI assistant that reads project-level instructions will understand and follow the architecture automatically.

## License

MIT
