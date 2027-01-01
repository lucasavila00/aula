#!/bin/bash
# The sound server of the sound bench, the same as on a Linux desktop: PipeWire with its usual blocks, and one output that
# plays nothing. Its programs have real-time priority, as on a desktop, so a gap is of the program that plays.
#
#   sound-bench/server.sh <command> ...   runs the command with this server
set -e
folder=$(mktemp -d)
export XDG_RUNTIME_DIR=$folder XDG_CONFIG_HOME=$folder/config XDG_STATE_HOME=$folder/state
export ALSA_CONFIG_PATH=/dev/null
unset PULSE_SERVER PIPEWIRE_REMOTE
mkdir -p "$folder/config/pipewire/pipewire.conf.d"
cat > "$folder/config/pipewire/pipewire.conf.d/silent.conf" <<'CONF'
context.objects = [
  { factory = adapter
    args = {
      factory.name = support.null-audio-sink
      node.name = silent
      media.class = Audio/Sink
      audio.position = [ FL FR ]
      object.linger = true
    }
  }
]
CONF
eval "$(dbus-launch --sh-syntax)"
pipewire & servers=($!)
sleep 1
wireplumber & servers+=($!)
pipewire-pulse & servers+=($!)
trap 'kill "${servers[@]}" "$DBUS_SESSION_BUS_PID"; rm -rf "$folder"' EXIT
sleep 2
for server in "${servers[@]}"; do sudo chrt --all-tasks --fifo --pid 30 "$server"; done
"$@"
