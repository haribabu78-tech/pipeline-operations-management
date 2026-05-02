import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AsyncContent } from "../../src/components/ui/AsyncContent";

describe("AsyncContent", () => {
  it("renders a loading skeleton block", () => {
    render(
      <AsyncContent loading error={null} isEmpty={false} emptyTitle="Empty" emptyDescription="No data">
        <div>Ready</div>
      </AsyncContent>
    );

    expect(screen.getByText("Loading content")).toBeInTheDocument();
  });

  it("renders retry state for errors", async () => {
    const onRetry = vi.fn();
    const user = userEvent.setup();

    render(
      <AsyncContent loading={false} error="Request failed." isEmpty={false} emptyTitle="Empty" emptyDescription="No data" onRetry={onRetry}>
        <div>Ready</div>
      </AsyncContent>
    );

    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(screen.getByText("Unable to load this section")).toBeInTheDocument();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("renders empty state when there is no data", () => {
    render(
      <AsyncContent loading={false} error={null} isEmpty emptyTitle="No rows" emptyDescription="Try a different filter.">
        <div>Ready</div>
      </AsyncContent>
    );

    expect(screen.getByText("No rows")).toBeInTheDocument();
    expect(screen.queryByText("Ready")).not.toBeInTheDocument();
  });
});
