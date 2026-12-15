---
name: glasgow
description: Use the Glasgow Interface Explorer from this container — attach the device via usbip, build and run applets (UART, SPI, I2C, JTAG, SWD, flashrom...), flash firmware, probe targets. Use when the task involves a Glasgow device or glasgow applets.
---

# Glasgow Interface Explorer

The `glasgow` CLI is installed system-wide via pipx, always from git
(upstream publishes no PyPI releases or tags; the installed revision is
whatever `main` was at image build time — re-run the feature build to
update). Bitstreams build with the native toolchain (apt `yosys`, `nextpnr-ice40`,
`fpga-icestorm`/`fpga-icestorm-chipdb` — Glasgow's toolchain probe needs
icepack and icetime, picked automatically; override with
`GLASGOW_TOOLCHAIN=system|builtin|none`). Bitstream caches live under
`~/.cache/GlasgowEmbedded`.

## Device access (do this first)

The device is never mounted from the host — attach it over usbip (the
machine it is plugged into runs `usbipd` with the device shared; see the
usbip skill):

```bash
usbip-list                # exported devices; Glasgow is USB 20b7:9db1
usbip-attach -b <busid>   # creates the /dev/bus/usb node (chmod 666)
glasgow list              # prints the serial, e.g. C3-20240101T000000Z
```

`glasgow list` shows nothing after a successful attach → check the node
exists and is openable (`ls -la /dev/bus/usb/`), then detach
(`usbip-detach`) and re-attach.

## Common operations

| Command | Purpose |
|---|---|
| `glasgow list` | Enumerate attached devices (the serial is the `--rev` value) |
| `glasgow build --rev C3 <applet> ...` | Build applet gateware only (works without a device) |
| `glasgow flash --rev C3 <applet> ...` | Build, load onto the device, keep running |
| `glasgow run --rev C3 <applet> ...` | Build, load, run until Ctrl-C, then remove the applet |
| `glasgow repl --rev C3 <applet> ...` | Interactive Python session over the applet |
| `glasgow voltage --rev C3 3.3` | Set the I/O voltage — do this before wiring the target |
| `glasgow applets` | List every available applet |
| `glasgow applet help <applet>` | Arguments an applet accepts |

Applet examples: `uart --baud 115200`, `spi-controller`, `i2c-controller`,
`jtag-probe`, `swd-probe`, `memory-25q`, `analyzer`.

## Safety

- Set the I/O voltage **before** connecting target logic, and never feed
  a driven voltage into Glasgow I/O that is powered lower.
- Glasgow does not power the target by default; power targets separately
  unless the applet explicitly provides a power rail.
- If a build fails after an image rebuild, the bitstream cache may be
  stale — clear `~/.cache/GlasgowEmbedded` and rebuild.
