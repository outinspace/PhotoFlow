"""How a shutter speed is written for the info sheet."""

import pytest

from photoflow.steps.extract import _format_exposure


@pytest.mark.parametrize(
    "seconds,expected",
    [
        (0.000125, "1/8000"),
        (0.004, "1/250"),
        (0.01666666667, "1/60"),
        (0.25, "1/4"),
        (0.3333333333, "1/3"),
        (0.5, "1/2"),
        # No fraction is close to these, so rounding to one would misstate them.
        (0.4, "0.4"),
        (0.6, "0.6"),
        (0.8, "0.8"),
        (0.99, "1"),
        (1, "1"),
        (1.333333333, "1.3"),
        (30, "30"),
    ],
)
def test_a_shutter_speed_reads_as_it_would_on_a_camera(seconds, expected):
    assert _format_exposure(seconds) == expected


@pytest.mark.parametrize("value", [0, -1, "inf", "undef", "", None])
def test_a_meaningless_shutter_speed_is_left_out(value):
    assert _format_exposure(value) is None
