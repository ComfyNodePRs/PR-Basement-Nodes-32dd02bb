# Story Loader: feeds a photo-story .md file into the graph one shot at a time.
#
# Stories live in STORY_DIR and are named "NN - Title.md" (files starting with
# "_", like the template, are skipped). Each shot in the file looks like:
#
#   ### 1. Wheels Up
#   **Aspect ratio:** 16:9 (2048 × 1152)
#   > First prompt paragraph...
#   >
#   > Expression: ...
#   >
#   > Style: ...
#
# The blockquote paragraphs are joined with blank lines into one prompt.
#
# How a whole story runs: each queued job is one shot, rendered batch_size
# images at once (wire the batch_size output to the latent's batch size).
# Pressing Queue once queues every chosen shot in order, starting from the
# first one: web/story_loader.js asks /basement/story_shots how many shots
# there are and queues one job per shot, setting "run" itself (0, 1, 2...).
# A Queue batch count above 1 repeats the whole set that many times. Each
# shot saves as it finishes and the queue can be stopped at any point.

import hashlib
import os
import re

STORY_DIR = os.path.join(os.path.expanduser("~"), "Documents", "Adventure")

# Matches AspectRatioSizeNodeOfUtils' list, so the output can feed it directly.
ASPECT_RATIOS = ["1:1", "1:2", "3:5", "5:3", "2:1", "3:1", "1:3", "9:16", "16:9",
                 "3:4", "4:3", "2:3", "3:2", "9:21", "21:9"]

_SHOT = re.compile(r"^### (\d+)\. (.+?)\s*\n\*\*Aspect ratio:\*\* (\S+).*?\n((?:>.*\n?)+)", re.M)
_STORY_FILE = re.compile(r"^\d+.*\.md$", re.I)


def story_files(folder=STORY_DIR):
    try:
        names = os.listdir(folder)
    except OSError:
        return []
    return sorted(n for n in names if _STORY_FILE.match(n) and not n.startswith("_"))


def parse_story(text):
    """Return [{"number", "title", "aspect_ratio", "prompt"}] in file order."""
    shots = []
    for match in _SHOT.finditer(text):
        number, title, ratio, block = match.groups()
        paragraphs, current = [], []
        for line in block.splitlines():
            body = line[1:].strip()
            if body:
                current.append(body)
            elif current:
                paragraphs.append(" ".join(current))
                current = []
        if current:
            paragraphs.append(" ".join(current))
        if ratio not in ASPECT_RATIOS:
            raise ValueError(f"Shot {number} ({title}) has aspect ratio {ratio!r}, which isn't one of: {', '.join(ASPECT_RATIOS)}")
        shots.append({"number": int(number), "title": title.strip(), "aspect_ratio": ratio, "prompt": "\n\n".join(paragraphs)})
    return shots


def pick_shots(shots, wanted):
    """Filter by a list like "3, 8, 13" or "1-5, 12". Blank keeps every shot."""
    wanted = (wanted or "").strip()
    if not wanted:
        return shots
    numbers = set()
    for part in re.split(r"[,\s]+", wanted):
        if not part:
            continue
        if "-" in part:
            low, high = (int(x) for x in part.split("-", 1))
            numbers.update(range(low, high + 1))
        else:
            numbers.add(int(part))
    picked = [shot for shot in shots if shot["number"] in numbers]
    missing = sorted(numbers - {shot["number"] for shot in shots})
    if missing:
        raise ValueError(f"These shots aren't in the story: {', '.join(map(str, missing))}")
    return picked


def safe_name(text):
    return re.sub(r"\s+", " ", re.sub(r"[^\w\- ]", "", text)).strip()


def load_shots(story, shots, folder=STORY_DIR):
    """Parse a story file and return the chosen shots, with clear errors."""
    path = os.path.join(folder, story)
    if not os.path.isfile(path):
        raise FileNotFoundError(f"Story file not found: {path}")
    with open(path, encoding="utf-8") as handle:
        all_shots = parse_story(handle.read())
    if not all_shots:
        raise ValueError(f"No shots found in {story}. Each shot needs a '### N. Title' heading, an '**Aspect ratio:**' line and a > prompt block.")
    return pick_shots(all_shots, shots)


def register_routes():
    """GET /basement/story_shots?story=..&shots=.. -> how many jobs one Queue press needs."""
    try:
        from server import PromptServer
        from aiohttp import web
    except Exception:
        return  # outside ComfyUI (tests)

    @PromptServer.instance.routes.get("/basement/story_shots")
    async def story_shots(request):
        query = request.rel_url.query
        try:
            chosen = load_shots(query.get("story", ""), query.get("shots", ""))
        except (OSError, ValueError) as error:
            return web.json_response({"error": str(error)}, status=400)
        return web.json_response({"count": len(chosen), "numbers": [shot["number"] for shot in chosen]},
                                 headers={"Cache-Control": "no-store"})


class BasementStoryLoader:
    NAME = "Basement Story Loader"
    CATEGORY = "Basement/Story"

    @classmethod
    def INPUT_TYPES(cls):
        files = story_files() or ["(no stories found)"]
        return {
            "required": {
                "story": (files, {"tooltip": f"Story files named 'NN - Title.md' in {STORY_DIR}. Press R in ComfyUI to refresh the list."}),
                "batch_size": ("INT", {"default": 4, "min": 1, "max": 64, "tooltip": "Images per shot, rendered together in one batch. Wire the batch_size output to the latent's batch size."}),
                "shots": ("STRING", {"default": "", "tooltip": "Only these shots, e.g. '3, 8, 13' or '1-5'. Blank runs every shot."}),
                "run": ("INT", {"default": 0, "min": 0, "max": 0xFFFFFFFF,
                                "tooltip": "Set automatically. Every Queue press starts again from the first shot."}),
            }
        }

    RETURN_TYPES = ("STRING", "COMBO", "INT", "STRING", "INT", "STRING")
    RETURN_NAMES = ("prompt", "aspect_ratio", "batch_size", "name", "shot_number", "info")
    FUNCTION = "load"

    @classmethod
    def IS_CHANGED(cls, story, batch_size, shots, run):
        # Re-read when the file is edited, even if the widgets didn't change.
        path = os.path.join(STORY_DIR, story)
        try:
            with open(path, "rb") as handle:
                digest = hashlib.sha256(handle.read()).hexdigest()
        except OSError:
            digest = ""
        return f"{digest}|{batch_size}|{shots}|{run}"

    def load(self, story, batch_size, shots, run, folder=STORY_DIR):
        chosen = load_shots(story, shots, folder)
        total = len(chosen)
        position = run % total
        shot = chosen[position]
        story_title = re.sub(r"^\d+\s*-\s*", "", os.path.splitext(story)[0])
        name = safe_name(f"{story_title} {shot['number']:02d} {shot['title']}")
        info = (f"{story_title}: shot {shot['number']} '{shot['title']}' ({shot['aspect_ratio']}), "
                f"{batch_size} images. Job {position + 1} of {total}.")
        print(f"[Basement Story Loader] {info}")
        return (shot["prompt"], shot["aspect_ratio"], batch_size, name, shot["number"], info)
