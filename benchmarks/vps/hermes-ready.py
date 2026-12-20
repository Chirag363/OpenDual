#!/usr/bin/env python3
"""Exit successfully when the local Hermes API reports healthy."""
import urllib.request
import sys

try:
    with urllib.request.urlopen('http://127.0.0.1:8642/health', timeout=1) as response:
        sys.exit(0 if response.status == 200 else 1)
except OSError:
    sys.exit(1)
