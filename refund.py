"""Chai Corner Café - Customer Refund SOP decision tool.

Simple one-file script that asks 4 questions and decides whether a refund
should be approved, rejected, or sent to a manager.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

# --- SOP constants -----------------------------------------------------------

REFUND_WINDOW_DAYS = 7
MANAGER_APPROVAL_LIMIT = 500
REFUND_METHOD_NOTE = "same as original payment method (cash/UPI)"

Decision = Literal["Approve", "Reject", "Ask manager"]


# --- Data models -------------------------------------------------------------


@dataclass(frozen=True)
class RefundRequest:
    """Input details for a refund request (4 questions)."""

    days_since_purchase: int
    has_bill: bool
    is_opened: bool
    amount: float


@dataclass(frozen=True)
class RefundDecision:
    """Outcome of evaluating a refund request."""

    decision: Decision
    reason: str
    refund_method: str | None = None


# --- Core logic --------------------------------------------------------------


def validate_request(request: RefundRequest) -> list[str]:
    """Return input validation errors (empty when valid)."""
    errors: list[str] = []
    if request.days_since_purchase < 0:
        errors.append("Days since purchase cannot be negative.")
    if request.amount < 0:
        errors.append("Amount cannot be negative.")
    return errors


def evaluate_refund(request: RefundRequest) -> RefundDecision:
    """Evaluate a refund request against the SOP.

    Decision order (per SOP):
    - If any of rules 1-3 fails: Reject.
    - If rules 1-3 pass and amount is above 1500: Ask manager.
    - Otherwise: Approve.
    """
    errors = validate_request(request)
    if errors:
        return RefundDecision(decision="Reject", reason="Invalid request: " + " ".join(errors))

    # Rule 1: allowed only within 7 days of purchase.
    if request.days_since_purchase > REFUND_WINDOW_DAYS:
        return RefundDecision(
            decision="Reject",
            reason=(
                f"Purchase was {request.days_since_purchase} day(s) ago; "
                f"refunds are allowed only within {REFUND_WINDOW_DAYS} days."
            ),
        )

    # Rule 2: customer must show the bill.
    if not request.has_bill:
        return RefundDecision(
            decision="Reject",
            reason="Customer did not show the bill.",
        )

    # Rule 3: opened food/drink gets no refund.
    if request.is_opened:
        return RefundDecision(
            decision="Reject",
            reason="Food or drink has been opened; no refund allowed.",
        )

    # Rule 4: refunds above 1500 need manager approval.
    if request.amount > MANAGER_APPROVAL_LIMIT:
        return RefundDecision(
            decision="Ask manager",
            reason=(
                f"Amount {request.amount:g} is above {MANAGER_APPROVAL_LIMIT}; "
                "manager approval is required."
            ),
            refund_method=REFUND_METHOD_NOTE,
        )

    # All rules passed.
    return RefundDecision(
        decision="Approve",
        reason="All SOP conditions met.",
        refund_method=REFUND_METHOD_NOTE,
    )


# --- CLI (4-question questionnaire) -----------------------------------------


def _prompt_yes_no(prompt: str) -> bool:
    while True:
        value = input(f"{prompt} (y/n): ").strip().lower()
        if value in {"y", "yes"}:
            return True
        if value in {"n", "no"}:
            return False
        print("Please enter 'y' or 'n'.")


def _prompt_non_negative_int(prompt: str) -> int:
    while True:
        raw = input(f"{prompt}: ").strip()
        try:
            value = int(raw)
        except ValueError:
            print("Please enter a whole number.")
            continue
        if value < 0:
            print("Please enter a non-negative number.")
            continue
        return value


def _prompt_non_negative_amount(prompt: str) -> float:
    while True:
        raw = input(f"{prompt}: ").strip()
        try:
            value = float(raw)
        except ValueError:
            print("Please enter a valid amount (e.g. 250 or 250.50).")
            continue
        if value < 0:
            print("Please enter a non-negative amount.")
            continue
        return value


def format_decision(result: RefundDecision) -> str:
    lines = [
        f"Decision: {result.decision}",
        f"Reason: {result.reason}",
    ]
    if result.refund_method:
        lines.append(f"Refund method: {result.refund_method}.")
    return "\n".join(lines)


def main() -> None:
    print("Chai Corner Cafe - Refund Checker")
    print("Answer these 4 questions to check refund eligibility.\n")

    request = RefundRequest(
        days_since_purchase=_prompt_non_negative_int("1. How many days since the purchase?"),
        has_bill=_prompt_yes_no("2. Does the customer have the bill?"),
        is_opened=_prompt_yes_no("3. Has the food/drink been opened?"),
        amount=_prompt_non_negative_amount("4. What is the refund amount?"),
    )

    result = evaluate_refund(request)
    print("\n" + format_decision(result))


if __name__ == "__main__":
    main()
