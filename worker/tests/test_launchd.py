import plistlib
import sys

import pytest

from photoflow import launchd


def test_plist_runs_this_interpreter_with_the_photoflow_settings(monkeypatch):
    monkeypatch.setenv("PHOTOFLOW_S3_BUCKET", "photos")
    monkeypatch.setenv("UNRELATED", "no")

    generated = plistlib.loads(plistlib.dumps(launchd.plist("photos", 9, 30)))

    # One agent and one log per bucket, so two libraries can share a Mac.
    assert generated["Label"] == "space.outin.photoflow.photos"
    assert generated["StandardOutPath"].endswith("photoflow-photos.log")
    assert generated["StartCalendarInterval"] == {"Hour": 9, "Minute": 30}
    # In this checkout the agent goes through uv run, so a git pull is picked up.
    assert generated["ProgramArguments"][1:] == ["run", "--directory", str(launchd.PROJECT), "worker"]
    assert generated["EnvironmentVariables"]["PHOTOFLOW_S3_BUCKET"] == "photos"
    assert "UNRELATED" not in generated["EnvironmentVariables"]
    assert "PATH" in generated["EnvironmentVariables"]
    assert generated["StandardErrorPath"] == generated["StandardOutPath"]


def test_parse_time():
    assert launchd.parse_time("09:00") == (9, 0)
    assert launchd.parse_time("21:30") == (21, 30)
    assert launchd.parse_time("7") == (7, 0)
    for bad in ("24:00", "9:60", "noon", ""):
        with pytest.raises(ValueError):
            launchd.parse_time(bad)


TETHERED = "   route to: default\n    gateway: 172.20.10.1\n  interface: en0\n"
AT_HOME = "   route to: default\n    gateway: 192.168.1.1\n  interface: en0\n"


def test_classify_network_recognises_an_iphone_gateway():
    assert launchd.classify_network(TETHERED) == launchd.HOTSPOT
    assert launchd.classify_network(AT_HOME) == launchd.OK


def test_classify_network_with_no_default_route_is_offline():
    assert launchd.classify_network("") == launchd.OFFLINE
    assert launchd.classify_network("   route to: default\n") == launchd.OFFLINE


def test_classify_network_recognises_an_android_lease():
    as_text = "vendor_specific (opaque): ANDROID_METERED\n"
    # The marker split across two lines of a hex dump.
    hex_dump = (
        "vendor_specific (opaque):\n"
        "0000  41 4e 44 52 4f 49 44 5f\n"
        "0008  4d 45 54 45 52 45 44\n"
    )
    ordinary = "router (ip_mult): {192.168.1.1}\nvendor_specific (opaque):\n0000  01 02 03\n"

    assert launchd.classify_network(AT_HOME, as_text) == launchd.HOTSPOT
    assert launchd.classify_network(AT_HOME, hex_dump) == launchd.HOTSPOT
    assert launchd.classify_network(AT_HOME, ordinary) == launchd.OK


class FakeClock:
    def __init__(self):
        self.now = 0.0

    def __call__(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds


def test_wait_for_network_waits_for_wifi_to_join():
    clock = FakeClock()
    states = iter([launchd.OFFLINE, launchd.OFFLINE, launchd.OK])

    result = launchd.wait_for_network(
        "https://s3.example.com", wait=600, poll=30,
        state=lambda: next(states), reachable=lambda url: True,
        sleep=clock.sleep, clock=clock,
    )

    assert result == launchd.OK
    assert clock.now == 60


def test_wait_for_network_needs_the_endpoint_to_answer():
    clock = FakeClock()
    answers = iter([False, True])

    result = launchd.wait_for_network(
        "https://s3.example.com", wait=600, poll=30,
        state=lambda: launchd.OK, reachable=lambda url: next(answers),
        sleep=clock.sleep, clock=clock,
    )

    assert result == launchd.OK
    assert clock.now == 30


def test_wait_for_network_gives_up_after_the_wait():
    clock = FakeClock()

    result = launchd.wait_for_network(
        "https://s3.example.com", wait=600, poll=30,
        state=lambda: launchd.OFFLINE, reachable=lambda url: True,
        sleep=clock.sleep, clock=clock,
    )

    assert result == launchd.OFFLINE
    assert clock.now == 600


def test_wait_for_network_stops_at_once_on_a_hotspot():
    clock = FakeClock()

    result = launchd.wait_for_network(
        "https://s3.example.com", wait=600, poll=30,
        state=lambda: launchd.HOTSPOT, reachable=lambda url: True,
        sleep=clock.sleep, clock=clock,
    )

    assert result == launchd.HOTSPOT
    assert clock.now == 0


def test_report_failure_is_silent_in_a_terminal(monkeypatch, tmp_path):
    monkeypatch.setattr(launchd, "FAILURE_NOTE", tmp_path / "failed.txt")
    monkeypatch.setattr(sys.stderr, "isatty", lambda: True)

    launchd.report_failure("boom")

    assert not (tmp_path / "failed.txt").exists()
