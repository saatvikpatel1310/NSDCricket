const page = document.querySelector("[data-page]");

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function postJson(url, payload = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "Request failed.");
  }
  return data;
}

function showError(element, message) {
  if (!element) return;
  element.textContent = message;
  element.classList.remove("hidden");
}

function hideError(element) {
  if (!element) return;
  element.classList.add("hidden");
  element.textContent = "";
}

function validateTeamSetup(form) {
  const teamA = form.elements.team_a.value.trim();
  const teamB = form.elements.team_b.value.trim();
  if (!teamA || !teamB) {
    throw new Error("Enter both team names to continue.");
  }
  if (teamA.toLowerCase() === teamB.toLowerCase()) {
    throw new Error("Teams must have different names.");
  }
  return { teamA, teamB };
}

function renderTournamentPage() {
  const newGameButton = document.getElementById("new-game-button");
  const panel = document.getElementById("match-create-panel");
  const cancelButton = document.getElementById("cancel-new-game");
  const continueButton = document.getElementById("continue-setup");
  const tossPanel = document.getElementById("toss-panel");
  const performTossButton = document.getElementById("perform-toss");
  const createMatchButton = document.getElementById("create-match-submit");
  const tossResultText = document.getElementById("toss-result");
  const tossResultInput = document.getElementById("toss-result-input");
  const tossWinnerInput = document.getElementById("toss-winner-input");
  const tossDecisionInput = document.getElementById("toss-decision-input");
  const tossChoice = document.getElementById("toss-choice");
  const tossChoiceText = document.getElementById("toss-choice-text");
  const chooseBatButton = document.getElementById("choose-bat");
  const chooseBallButton = document.getElementById("choose-ball");
  const coin = document.getElementById("coin");
  const form = document.getElementById("new-game-form");
  const errorEl = document.getElementById("new-game-error");

  if (!form) return;

  const resetSetup = () => {
    hideError(errorEl);
    tossPanel.classList.add("hidden");
    tossResultText.classList.add("hidden");
    tossResultText.textContent = "";
    tossResultInput.value = "";
    tossWinnerInput.value = "";
    tossDecisionInput.value = "";
    tossChoice.classList.add("hidden");
    tossChoiceText.textContent = "";
    createMatchButton.classList.add("hidden");
    performTossButton.disabled = false;
    performTossButton.textContent = "Perform Toss";
    coin.classList.remove("flipping", "show-heads", "show-tails");
  };

  newGameButton?.addEventListener("click", () => {
    panel.classList.remove("hidden");
    resetSetup();
  });

  cancelButton?.addEventListener("click", () => {
    panel.classList.add("hidden");
    form.reset();
    resetSetup();
  });

  continueButton?.addEventListener("click", () => {
    hideError(errorEl);
    try {
      validateTeamSetup(form);
      tossPanel.classList.remove("hidden");
    } catch (error) {
      showError(errorEl, error.message);
    }
  });

  performTossButton?.addEventListener("click", async () => {
    hideError(errorEl);
    let teams;
    try {
      teams = validateTeamSetup(form);
    } catch (error) {
      showError(errorEl, error.message);
      return;
    }

    tossResultText.classList.add("hidden");
    tossChoice.classList.add("hidden");
    createMatchButton.classList.add("hidden");
    performTossButton.disabled = true;
    performTossButton.textContent = "Flipping...";
    coin.classList.remove("show-heads", "show-tails");
    coin.classList.add("flipping");

    window.setTimeout(() => {
      const tossResult = Math.random() > 0.5 ? "Heads" : "Tails";
      const tossWinner = tossResult === "Heads" ? teams.teamA : teams.teamB;
      tossResultInput.value = tossResult;
      tossWinnerInput.value = tossWinner;
      tossDecisionInput.value = "";
      coin.classList.remove("flipping");
      coin.classList.add(tossResult === "Heads" ? "show-heads" : "show-tails");
      tossResultText.innerHTML = `<strong>${escapeHtml(tossResult)}</strong>! ${escapeHtml(tossWinner)} won the toss.`;
      tossResultText.classList.remove("hidden");
      tossChoiceText.textContent = `${tossWinner} won the toss. What do they choose?`;
      tossChoice.classList.remove("hidden");
      performTossButton.disabled = false;
      performTossButton.textContent = "Flip Again";
      createMatchButton.classList.add("hidden");
    }, 1800);
  });

  chooseBatButton?.addEventListener("click", () => {
    const tossWinner = tossWinnerInput.value;
    if (!tossWinner) {
      showError(errorEl, "Perform the toss first.");
      return;
    }
    tossDecisionInput.value = "bat";
    hideError(errorEl);
    tossChoiceText.textContent = `${tossWinner} chose to bat first.`;
    createMatchButton.classList.remove("hidden");
  });

  chooseBallButton?.addEventListener("click", () => {
    const tossWinner = tossWinnerInput.value;
    if (!tossWinner) {
      showError(errorEl, "Perform the toss first.");
      return;
    }
    tossDecisionInput.value = "bowl";
    hideError(errorEl);
    tossChoiceText.textContent = `${tossWinner} chose to bowl first.`;
    createMatchButton.classList.remove("hidden");
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    hideError(errorEl);
    try {
      validateTeamSetup(form);
      if (!tossResultInput.value || !tossWinnerInput.value) {
        throw new Error("Perform the toss before starting the match.");
      }
      if (!tossDecisionInput.value) {
        throw new Error("Choose whether the toss winner bats or balls first.");
      }
      const formData = new FormData(form);
      const payload = Object.fromEntries(formData.entries());
      const data = await postJson("/matches", payload);
      window.location.href = data.redirect_url;
    } catch (error) {
      showError(errorEl, error.message);
    }
  });
}

function renderScoreboard(state) {
  const scoreboard = document.getElementById("sticky-scoreboard");
  if (!scoreboard) return;

  const active = state.active_innings;
  const innings = active || state.innings[state.innings.length - 1] || {};
  const targetCards =
    active && active.innings_number === 2 && state.target
      ? `
        <div class="mini-stat">
          <span class="scoreboard-title">Target</span>
          <strong>${state.target}</strong>
        </div>
        <div class="mini-stat">
          <span class="scoreboard-title">Required</span>
          <strong>${state.required_runs}</strong>
        </div>
      `
      : "";

  scoreboard.innerHTML = `
    <div class="scoreboard-head">
      <div>
        <div class="scoreboard-title">Current Match</div>
        <div class="score-mainline">${innings.total_runs ?? 0}/${innings.wickets ?? 0}</div>
        <div class="scoreboard-subline">${escapeHtml(innings.batting_team || "Match")} batting</div>
      </div>
      <div class="scoreboard-side">
        <span class="status-pill ${state.match.status === "Completed" ? "completed" : "live"}">${escapeHtml(state.match.status)}</span>
        ${
          state.match.toss_summary
            ? `<div class="toss-badge">${escapeHtml(state.match.toss_summary)}</div>`
          : ""
        }
      </div>
    </div>
    <div class="score-meta">
      <div class="mini-stat"><span class="scoreboard-title">Overs</span><strong>${escapeHtml(innings.overs || "0.0")}</strong></div>
      <div class="mini-stat"><span class="scoreboard-title">Striker</span><strong>${escapeHtml(innings.striker_name || "N/A")}</strong></div>
      <div class="mini-stat"><span class="scoreboard-title">Bowler</span><strong>${escapeHtml(innings.current_bowler_name || "N/A")}</strong></div>
      ${targetCards}
    </div>
    <div class="live-strip">
      <div class="live-chip"><span class="scoreboard-title">Non-striker</span><strong>${escapeHtml(innings.non_striker_name || "N/A")}</strong></div>
      ${
        state.match.winner
          ? `<div class="live-chip"><span class="scoreboard-title">Winner</span><strong>${escapeHtml(state.match.winner)}</strong></div>`
          : ""
      }
    </div>
  `;
}

function renderInningsTables(innings, canEditNames) {
  const battingRows = innings.batting_stats
    .map((player) => {
      const role =
        innings.striker_name === player.player_name
          ? "striker"
          : innings.non_striker_name === player.player_name
            ? "non_striker"
            : "batter";
      return `
        <tr>
          <td>
            ${
              canEditNames
                ? `<button class="name-chip" type="button" data-edit-player="${escapeHtml(player.player_name)}" data-role="${role}" data-innings-id="${innings.id}">${escapeHtml(player.player_name)}</button>`
                : escapeHtml(player.player_name)
            }
          </td>
          <td>${player.runs}</td>
          <td>${player.balls}</td>
        </tr>
      `;
    })
    .join("");

  const bowlingRows = innings.bowling_stats
    .map(
      (player) => `
        <tr>
          <td>
            ${
              canEditNames
                ? `<button class="name-chip" type="button" data-edit-player="${escapeHtml(player.player_name)}" data-role="bowler" data-innings-id="${innings.id}">${escapeHtml(player.player_name)}</button>`
                : escapeHtml(player.player_name)
            }
          </td>
          <td>${escapeHtml(player.overs)}</td>
          <td>${player.runs_conceded}</td>
          <td>${player.wickets}</td>
        </tr>
      `
    )
    .join("");

  return `
    <div class="table-title">Batting</div>
    <table class="stats-table">
      <thead>
        <tr>
          <th>Name</th>
          <th>R</th>
          <th>B</th>
        </tr>
      </thead>
      <tbody>${battingRows || `<tr><td colspan="3">No batting entries yet.</td></tr>`}</tbody>
    </table>
    <div class="table-title">Bowling</div>
    <table class="stats-table">
      <thead>
        <tr>
          <th>Name</th>
          <th>Ov</th>
          <th>R</th>
          <th>W</th>
        </tr>
      </thead>
      <tbody>${bowlingRows || `<tr><td colspan="4">No bowling entries yet.</td></tr>`}</tbody>
    </table>
  `;
}

function renderInningsList(state) {
  const list = document.getElementById("innings-list");
  if (!list) return;

  list.innerHTML = state.innings
    .map((innings) => {
      const canEditNames = !innings.is_locked && state.match.status !== "Completed";
      return `
        <article class="innings-card ${canEditNames ? "innings-card-live" : ""}">
          <div class="innings-card-header">
            <div>
              <p class="eyebrow">Innings ${innings.innings_number}</p>
              <h3>${escapeHtml(innings.batting_team)} batting</h3>
              <div class="scoreline">${innings.total_runs}/${innings.wickets} <span class="subtle-text">(${escapeHtml(innings.overs)})</span></div>
            </div>
            <div>
              ${innings.is_locked ? `<span class="badge-lock">Locked</span>` : `<span class="status-pill live">Tap names to edit</span>`}
            </div>
          </div>
          <p class="innings-meta">Bowling: ${escapeHtml(innings.bowling_team)}</p>
          ${renderInningsTables(innings, canEditNames)}
        </article>
      `;
    })
    .join("");
}

function promptForPlayer(message, fallback) {
  const result = window.prompt(message, fallback || "");
  if (result === null) return null;
  const value = result.trim();
  if (!value) {
    throw new Error("Player name cannot be empty.");
  }
  return value;
}

function renderControls(state, updateState) {
  const controls = document.getElementById("live-controls");
  if (!controls) return;

  const active = state.active_innings;
  const matchComplete = state.match.status === "Completed";

  if (!active || matchComplete) {
    controls.classList.add("disabled");
    controls.innerHTML = `
      <div class="controls-header">
        <div>
          <p class="eyebrow">Read Only</p>
          <h2>Scoring Locked</h2>
        </div>
      </div>
      <p class="subtle-text">This match can no longer be edited. The full scorecard remains available below.</p>
    `;
    return;
  }

  controls.classList.remove("disabled");

  const actionButtons = [0, 1, 2, 3, 4, 5, 6, 7]
    .map(
      (runs) => `
        <button class="score-btn" type="button" data-run="${runs}">
          <span>+${runs}</span>
        </button>
      `
    )
    .join("");

  const inningsLabel = active.innings_number === 1 ? "End Innings 1" : "End Innings 2";

  controls.innerHTML = `
    <div class="controls-header">
      <div>
        <p class="eyebrow">Live Scoring</p>
        <h2>${escapeHtml(active.batting_team)} innings</h2>
        <p class="subtle-text">Tap score buttons for instant autosave. Names remain editable until this innings is locked.</p>
      </div>
      <span class="status-pill live">Live</span>
    </div>
    <div class="action-grid">
      ${actionButtons}
      <button class="score-btn wicket" type="button" data-special="wicket"><span>Wicket</span></button>
      <button class="score-btn extra" type="button" data-special="wide"><span>Wide</span></button>
      <button class="score-btn extra" type="button" data-special="noball"><span>No Ball</span></button>
    </div>
    <div class="control-actions">
      <button class="ghost-btn" type="button" id="undo-action">Undo Last Action</button>
      <button class="danger-btn" type="button" id="end-innings-action">${inningsLabel}</button>
      ${active.innings_number === 2 ? `<button class="primary-btn" type="button" id="end-match-action">End Match</button>` : ""}
    </div>
    <p class="error-text hidden" id="match-error"></p>
  `;

  const errorEl = document.getElementById("match-error");

  async function handleAction(handler) {
    hideError(errorEl);
    try {
      const nextState = await handler();
      updateState(nextState);
    } catch (error) {
      if (String(error.message || "").toLowerCase().includes("cancelled")) {
        return;
      }
      showError(errorEl, error.message);
    }
  }

  controls.querySelectorAll("[data-run]").forEach((button) => {
    button.addEventListener("click", () =>
      handleAction(async () => {
        const payload = { event_type: "run", runs: Number(button.dataset.run) };
        if ((active.total_balls + 1) % 6 === 0) {
          payload.new_bowler_name = promptForPlayer(
            "Over complete. Enter the next bowler's name.",
            `${active.bowling_team} Bowler ${active.next_bowler_number}`
          );
          if (payload.new_bowler_name === null) {
            throw new Error("Scoring cancelled.");
          }
        }
        return postJson(`/innings/${active.id}/event`, payload);
      })
    );
  });

  controls.querySelector('[data-special="wicket"]')?.addEventListener("click", () =>
    handleAction(async () => {
      const payload = { event_type: "wicket" };
      if (active.wickets + 1 < 10) {
        payload.new_batter_name = promptForPlayer(
          "Enter the new batter's name.",
          `${active.batting_team} Batter ${active.next_batter_number}`
        );
        if (payload.new_batter_name === null) {
          throw new Error("Scoring cancelled.");
        }
      }
      if ((active.total_balls + 1) % 6 === 0 && active.wickets + 1 < 10) {
        payload.new_bowler_name = promptForPlayer(
          "Over complete. Enter the next bowler's name.",
          `${active.bowling_team} Bowler ${active.next_bowler_number}`
        );
        if (payload.new_bowler_name === null) {
          throw new Error("Scoring cancelled.");
        }
      }
      return postJson(`/innings/${active.id}/event`, payload);
    })
  );

  ["wide", "noball"].forEach((eventType) => {
    controls.querySelector(`[data-special="${eventType}"]`)?.addEventListener("click", () =>
      handleAction(() => postJson(`/innings/${active.id}/event`, { event_type: eventType }))
    );
  });

  document.getElementById("undo-action")?.addEventListener("click", () =>
    handleAction(() => postJson(`/innings/${active.id}/undo`))
  );

  document.getElementById("end-innings-action")?.addEventListener("click", () =>
    handleAction(async () => {
      const confirmed = window.confirm("Lock this innings permanently and continue?");
      if (!confirmed) {
        throw new Error("End innings cancelled.");
      }
      return postJson(`/innings/${active.id}/end`);
    })
  );

  document.getElementById("end-match-action")?.addEventListener("click", () =>
    handleAction(async () => {
      const confirmed = window.confirm("End the match and lock all scoring?");
      if (!confirmed) {
        throw new Error("End match cancelled.");
      }
      return postJson(`/match/${state.match.id}/end`);
    })
  );
}

function attachPlayerRenameHandlers(state, updateState) {
  document.querySelectorAll("[data-edit-player]").forEach((button) => {
    button.addEventListener("click", async () => {
      const inningsId = button.dataset.inningsId;
      const oldName = button.dataset.editPlayer;
      const role = button.dataset.role;
      const newName = window.prompt(`Update player name for ${oldName}`, oldName);
      if (newName === null) {
        return;
      }
      const trimmed = newName.trim();
      if (!trimmed) {
        window.alert("Player name cannot be empty.");
        return;
      }
      try {
        const nextState = await postJson(`/innings/${inningsId}/player`, {
          old_name: oldName,
          new_name: trimmed,
          role,
        });
        updateState(nextState);
      } catch (error) {
        window.alert(error.message);
      }
    });
  });
}

function renderMatchPage() {
  const root = document.getElementById("scoreboard-root");
  if (!root) return;

  let state = JSON.parse(root.dataset.state);

  const refresh = (nextState) => {
    state = nextState;
    renderScoreboard(state);
    renderControls(state, refresh);
    renderInningsList(state);
    attachPlayerRenameHandlers(state, refresh);
  };

  refresh(state);
}

if (page?.dataset.page === "tournament") {
  renderTournamentPage();
}

if (page?.dataset.page === "match") {
  renderMatchPage();
}
