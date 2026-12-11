#!/usr/bin/env python3
"""Entry point; the code lives in yourtube/ (see yourtube/README.md)."""
import os, runpy, sys
sys.path[:0] = [os.path.join(os.path.dirname(os.path.abspath(__file__)), "yourtube", g) for g in ("core", "sources", "ai", "search", "media", "server", "cli")]
runpy.run_module("local_setup", run_name="__main__")
