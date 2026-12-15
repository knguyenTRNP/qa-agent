"""Tiny, offline pytest project used for the JUnit integration check."""

import pytest


@pytest.mark.parametrize(("units", "allowed"), [(0, False), (1, True), (10, True), (11, False)])
def test_cart_limits(units, allowed):
    assert (1 <= units <= 10) is allowed
