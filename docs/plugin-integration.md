# Nib plugin integration contract

Nib separates plugin metadata, lifecycle, configuration, execution, and presentation.

- **Metadata** comes from the OpenTabletDriver plugin registry and local install tracking.
- **Lifecycle** installs, updates, and removes the upstream package through `otd`.
- **Configuration** reads and writes the plugin's actual OTD settings.
- **Execution** stays inside the original OpenTabletDriver plugin.
- **Presentation** is either a bespoke Nib experience or the generic metadata-driven editor.

## Integration states

`Native` means a version-compatible bespoke Nib interface is registered. `Generic` means Nib can
offer its generic parameter editor or a catalog-only view. `Unavailable` means the installed
plugin is incompatible with the active OpenTabletDriver version. If a native integration's
version range no longer matches, resolution falls back to `Generic`.

## Add a bespoke integration

Implement the experience in the appropriate `Pen`, `Area`, `Bindings`, or `Plugins` surface.
Keep controls connected to real OTD parameters, preserve the upstream plugin as the execution
backend, and label previews as simulated or measured. Add a `PluginIntegrationSpec` with an exact
plugin id and a supported version range to `registered_plugin_integrations()`. Lifecycle controls
remain independently available. This contract allows a feature to add its own interface without
refactoring the registry or lifecycle code.

## Verification

1. Run `blood check` and `blood test`.
2. Confirm install/update/uninstall remains separate from parameter editing.
3. Verify a compatible version resolves to `Native`, an unmatched version to `Generic`, and an
   incompatible driver to `Unavailable`.
4. Render the affected surface at 2× and inspect control alignment and state labels.
