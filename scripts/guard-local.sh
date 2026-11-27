#!/usr/bin/env bash
# Refuses to continue unless this shell is pointed at the local emulator.
# Run this before any cdk or aws command.
[ "$AWS_ENDPOINT_URL" = "https://127.0.0.1:9297" ] || { echo "Not the emulator"; exit 1; }
[ "$(aws sts get-caller-identity --query Account --output text)" = "000000000000" ] \
  || { echo "Wrong account"; exit 1; }
