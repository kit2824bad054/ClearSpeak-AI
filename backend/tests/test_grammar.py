import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import HTTPException
from language_tool_python.match import Match

import database
import grammar
import main
from coach import CoachRateLimitError

TEST_USER = {"id": 1, "name": "Test Student", "email": "student@example.com"}


def _make_lt_match(
    text: str,
    *,
    offset: int,
    length: int,
    rule_id: str,
    category_id: str,
    message: str,
    replacements: list[str],
    issue_type: str = "grammar",
) -> Match:
    """Build a real language_tool_python.Match object for deterministic tests."""
    attrib = {
        "message": message,
        "shortMessage": message,
        "replacements": [{"value": val} for val in replacements],
        "offset": offset,
        "length": length,
        "context": {"text": text, "offset": offset, "length": length},
        "sentence": text,
        "type": {"typeName": "Other"},
        "rule": {
            "id": rule_id,
            "description": message,
            "issueType": issue_type,
            "category": {"id": category_id, "name": category_id},
        },
    }
    return Match(attrib, text)


class _StubLanguageTool:
    def __init__(self, resolver):
        self._resolver = resolver
        self.calls: list[str] = []
        self.disabled_categories: set[str] = set()
        self.disabled_rules: set[str] = set()

    def check(self, text: str) -> list[Match]:
        self.calls.append(text)
        return self._resolver(text)


class TestSpokenGrammarModule(unittest.TestCase):
    def setUp(self):
        grammar.clear_grammar_cache()

    def tearDown(self):
        grammar.clear_grammar_cache()

    def test_spoken_rules_ignore_punctuation_capitalisation_and_spacing(self):
        transcript = "hello  world i spoke fast yesterday"
        stub_tool = _StubLanguageTool(
            lambda txt: [
                _make_lt_match(
                    txt,
                    offset=0,
                    length=5,
                    rule_id="UPPERCASE_SENTENCE_START",
                    category_id="CASING",
                    message="This sentence does not start with an uppercase letter.",
                    replacements=["Hello"],
                    issue_type="typographical",
                ),
                _make_lt_match(
                    txt,
                    offset=5,
                    length=2,
                    rule_id="WHITESPACE_RULE",
                    category_id="TYPOGRAPHY",
                    message="Possible whitespace error found.",
                    replacements=[" "],
                    issue_type="whitespace",
                ),
                _make_lt_match(
                    txt,
                    offset=11,
                    length=1,
                    rule_id="COMMA_COMPOUND_SENTENCE",
                    category_id="PUNCTUATION",
                    message="Use a comma before conjunctions.",
                    replacements=[" world,"],
                    issue_type="typographical",
                ),
            ]
        )

        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "grammar_test.db"
            with patch.object(
                grammar, "_create_language_tool", return_value=stub_tool
            ), patch.object(grammar, "_call_gemini") as mock_gemini:
                result = grammar.check_transcript_grammar(transcript, db_path=db_path)

        # Punctuation, capitalisation, and spacing rules must all be ignored
        self.assertEqual(result["mistake_count"], 0)
        self.assertEqual(result["mistakes"], [])
        self.assertEqual(result["flagged_sentences"], [])
        self.assertEqual(result["score"], 100.0)
        self.assertEqual(result["transcript"], transcript)
        mock_gemini.assert_not_called()

        # Also verify _create_language_tool disables spoken-ignored categories/rules on creation
        grammar._TOOL_INSTANCE = None
        try:
            with patch.object(grammar.shutil, "which", return_value=None), patch.dict(
                "os.environ", {"JAVA_HOME": "", "LANGUAGETOOL_REMOTE_SERVER": ""}, clear=False
            ), patch.object(
                grammar.language_tool_python,
                "LanguageToolPublicAPI",
                return_value=stub_tool,
            ) as mock_public_lt:
                configured = grammar._create_language_tool()
        finally:
            grammar._TOOL_INSTANCE = None

        mock_public_lt.assert_called_once_with("en-US")
        self.assertIn("CASING", configured.disabled_categories)
        self.assertIn("PUNCTUATION", configured.disabled_categories)
        self.assertIn("TYPOGRAPHY", configured.disabled_categories)
        self.assertIn("UPPERCASE_SENTENCE_START", configured.disabled_rules)
        self.assertIn("WHITESPACE_RULE", configured.disabled_rules)

    def test_detects_all_seven_categories_with_positions_and_only_sends_flagged_to_gemini(self):
        s_clean = "Welcome everyone to my demo today."
        s_agree = "She go to college every morning."
        s_tense = "Yesterday I walk to the lab."
        s_article = "He gave me a apple."
        s_prep = "We arrived to the station late."
        s_plural = "There are three book on the table."
        s_choice = "Their are many ideas here."
        s_repeat = "This is the the main result."

        transcript = " ".join(
            [s_clean, s_agree, s_tense, s_article, s_prep, s_plural, s_choice, s_repeat]
        )

        def resolver(txt: str) -> list[Match]:
            return [
                _make_lt_match(
                    txt,
                    offset=txt.index("go to") ,
                    length=2,
                    rule_id="HE_VERB_AGR",
                    category_id="GRAMMAR",
                    message="The pronoun 'She' requires 'goes'.",
                    replacements=["goes"],
                ),
                _make_lt_match(
                    txt,
                    offset=txt.index("walk"),
                    length=4,
                    rule_id="PAST_TENSE_VERB",
                    category_id="GRAMMAR",
                    message="Use past tense 'walked' with 'Yesterday'.",
                    replacements=["walked"],
                ),
                _make_lt_match(
                    txt,
                    offset=txt.index("a apple"),
                    length=1,
                    rule_id="EN_A_VS_AN",
                    category_id="MISC",
                    message="Use 'an' instead of 'a' before a vowel sound.",
                    replacements=["an"],
                ),
                _make_lt_match(
                    txt,
                    offset=txt.index("to the station"),
                    length=2,
                    rule_id="PREPOSITION_IN_ON_AT",
                    category_id="GRAMMAR",
                    message="Wrong preposition used after 'arrived'.",
                    replacements=["at"],
                ),
                _make_lt_match(
                    txt,
                    offset=txt.index("book"),
                    length=4,
                    rule_id="PLURAL_NOUN_AFTER_NUMBER",
                    category_id="GRAMMAR",
                    message="Use the plural noun 'books' after 'three'.",
                    replacements=["books"],
                ),
                _make_lt_match(
                    txt,
                    offset=txt.index("Their"),
                    length=5,
                    rule_id="CONFUSED_WORDS_THERE_THEIR",
                    category_id="CONFUSED_WORDS",
                    message="Did you mean 'There' instead of 'Their'?",
                    replacements=["There"],
                ),
                _make_lt_match(
                    txt,
                    offset=txt.index("the the"),
                    length=7,
                    rule_id="ENGLISH_WORD_REPEAT_RULE",
                    category_id="REDUNDANCY",
                    message="Possible typo: you repeated a word.",
                    replacements=["the"],
                ),
            ]

        stub_tool = _StubLanguageTool(resolver)
        captured_prompts: list[str] = []

        def fake_gemini(*, contents, system_instruction, **_kwargs):
            captured_prompts.append(contents)
            # Deliberately try to tamper with sentence 0 to verify anchoring keeps original text
            return json.dumps(
                {
                    "corrections": [
                        {
                            "index": 0,
                            "flagged_sentence": "INVENTED SENTENCE NOT SAID BY USER",
                            "simple_explanation": "Use 'goes' with 'She'.",
                            "corrected_sentence": "She goes to college every morning.",
                        },
                        {
                            "index": 1,
                            "simple_explanation": "Use past tense 'walked' for yesterday.",
                            "corrected_sentence": "Yesterday I walked to the lab.",
                        },
                        {
                            "index": 2,
                            "simple_explanation": "Use 'an' before 'apple'.",
                            "corrected_sentence": "He gave me an apple.",
                        },
                        {
                            "index": 3,
                            "simple_explanation": "Use 'at' after 'arrived'.",
                            "corrected_sentence": "We arrived at the station late.",
                        },
                        {
                            "index": 4,
                            "simple_explanation": "Use plural 'books' after 'three'.",
                            "corrected_sentence": "There are three books on the table.",
                        },
                        {
                            "index": 5,
                            "simple_explanation": "Use 'There' for existence.",
                            "corrected_sentence": "There are many ideas here.",
                        },
                        {
                            "index": 6,
                            "simple_explanation": "Remove the repeated 'the'.",
                            "corrected_sentence": "This is the main result.",
                        },
                    ]
                }
            )

        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "grammar_cats.db"
            with patch.object(
                grammar, "_create_language_tool", return_value=stub_tool
            ), patch.object(grammar, "_call_gemini", side_effect=fake_gemini):
                result = grammar.check_transcript_grammar(transcript, db_path=db_path)

        # Verify categories & mistake structure
        self.assertEqual(result["mistake_count"], 7)
        categories = [m["category"] for m in result["mistakes"]]
        self.assertEqual(
            categories,
            [
                "agreement",
                "tense",
                "article",
                "preposition",
                "plural",
                "word choice",
                "repetition",
            ],
        )

        for mistake in result["mistakes"]:
            self.assertIn("original", mistake)
            self.assertIn("position", mistake)
            self.assertIn("offset", mistake["position"])
            self.assertIn("length", mistake["position"])
            self.assertIn("suggested_correction", mistake)
            self.assertIn(mistake["category"], grammar.ALLOWED_CATEGORIES)
            self.assertTrue(mistake["reason"])
            self.assertNotIn("\n", mistake["reason"])
            # Position matches exact substring in original transcript
            offset = mistake["position"]["offset"]
            length = mistake["position"]["length"]
            self.assertEqual(transcript[offset : offset + length], mistake["original"])

        # Verify ONLY flagged sentences were sent to Gemini (clean sentence excluded)
        self.assertEqual(len(captured_prompts), 1)
        self.assertNotIn(s_clean, captured_prompts[0])
        self.assertIn(s_agree, captured_prompts[0])
        self.assertIn(s_repeat, captured_prompts[0])

        # Verify anchored flagged sentence was NOT altered by Gemini's tampered echo
        self.assertEqual(result["flagged_sentences"][0]["flagged_sentence"], s_agree)
        self.assertEqual(
            result["flagged_sentences"][0]["corrected_sentence"],
            "She goes to college every morning.",
        )

        # Verify score is strictly between 0 and 100
        self.assertGreater(result["score"], 0.0)
        self.assertLess(result["score"], 100.0)

    def test_caches_results_in_memory_and_sqlite(self):
        transcript = "He go home early."
        stub_tool = _StubLanguageTool(
            lambda txt: [
                _make_lt_match(
                    txt,
                    offset=3,
                    length=2,
                    rule_id="HE_VERB_AGR",
                    category_id="GRAMMAR",
                    message="Use 'goes' with 'He'.",
                    replacements=["goes"],
                )
            ]
        )
        gemini_calls = 0

        def fake_gemini(**_kwargs):
            nonlocal gemini_calls
            gemini_calls += 1
            return json.dumps(
                {
                    "corrections": [
                        {
                            "index": 0,
                            "simple_explanation": "Use 'goes' with 'He'.",
                            "corrected_sentence": "He goes home early.",
                        }
                    ]
                }
            )

        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "grammar_cache.db"
            with patch.object(
                grammar, "_create_language_tool", return_value=stub_tool
            ), patch.object(grammar, "_call_gemini", side_effect=fake_gemini):
                first = grammar.check_transcript_grammar(transcript, db_path=db_path)
                second = grammar.check_transcript_grammar(transcript, db_path=db_path)

                self.assertFalse(first["cached"])
                self.assertTrue(second["cached"])
                self.assertEqual(len(stub_tool.calls), 1)
                self.assertEqual(gemini_calls, 1)

                # Clear memory cache and verify SQLite persistent cache avoids re-running LT/Gemini
                grammar.clear_grammar_cache()
                third = grammar.check_transcript_grammar(transcript, db_path=db_path)
                self.assertTrue(third["cached"])
                self.assertEqual(third["score"], first["score"])
                self.assertEqual(third["mistakes"], first["mistakes"])
                self.assertEqual(len(stub_tool.calls), 1)
                self.assertEqual(gemini_calls, 1)

    def test_grammar_endpoint_validation_success_and_error_mapping(self):
        with self.assertRaises(HTTPException) as blank_ctx:
            main.check_grammar(
                main.GrammarCheckRequest(transcript="   "),
                current_user=TEST_USER,
            )
        self.assertEqual(blank_ctx.exception.status_code, 400)

        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "endpoint_test.db"
            with patch.object(database, "get_db_path", return_value=db_path), patch.object(
                main,
                "check_transcript_grammar",
                return_value={
                    "transcript": "She go there.",
                    "score": 68.0,
                    "max_score": 100,
                    "word_count": 3,
                    "mistake_count": 1,
                    "mistakes": [
                        {
                            "original": "go",
                            "position": {"offset": 4, "length": 2, "end": 6},
                            "suggested_correction": "goes",
                            "category": "agreement",
                            "reason": "Use 'goes' with 'She'.",
                            "sentence": "She go there.",
                        }
                    ],
                    "flagged_sentences": [
                        {
                            "flagged_sentence": "She go there.",
                            "simple_explanation": "Use 'goes' after 'She'.",
                            "corrected_sentence": "She goes there.",
                        }
                    ],
                    "cached": False,
                },
            ):
                response = main.check_grammar(
                    main.GrammarCheckRequest(transcript="She go there.", attempt_id=12),
                    current_user=TEST_USER,
                )
                notebook = main.read_grammar_notebook(current_user=TEST_USER)
        self.assertEqual(response["score"], 68.0)
        self.assertEqual(response["mistakes"][0]["category"], "agreement")
        self.assertEqual(notebook["total_mistakes"], 1)
        self.assertEqual(notebook["top_category"], "agreement")

        with patch.object(
            main,
            "check_transcript_grammar",
            side_effect=grammar.GrammarServiceError("LT unavailable"),
        ):
            with self.assertRaises(HTTPException) as lt_err:
                main.check_grammar(
                    main.GrammarCheckRequest(transcript="She go there."),
                    current_user=TEST_USER,
                )
        self.assertEqual(lt_err.exception.status_code, 502)

        with patch.object(
            main,
            "check_transcript_grammar",
            side_effect=CoachRateLimitError("Rate limit"),
        ):
            with self.assertRaises(HTTPException) as rate_err:
                main.check_grammar(
                    main.GrammarCheckRequest(transcript="She go there."),
                    current_user=TEST_USER,
                )
        self.assertEqual(rate_err.exception.status_code, 429)

    def test_grammar_notebook_groups_by_category_isolates_users_and_builds_weekly_chart(self):
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "notebook.db"
            user_a = database.create_user("Alice", "alice@example.com", "hash", db_path=db_path)
            user_b = database.create_user("Bob", "bob@example.com", "hash", db_path=db_path)

            first_result = {
                "score": 72.0,
                "word_count": 12,
                "mistakes": [
                    {
                        "original": "a",
                        "suggested_correction": "an",
                        "sentence": "He ate a apple.",
                        "category": "article",
                        "reason": "Use 'an' before a vowel sound.",
                    },
                    {
                        "original": "a",
                        "suggested_correction": "an",
                        "sentence": "She brought a umbrella.",
                        "category": "article",
                        "reason": "Use 'an' before a vowel sound.",
                    },
                    {
                        "original": "go",
                        "suggested_correction": "goes",
                        "sentence": "He go early.",
                        "category": "agreement",
                        "reason": "Use 'goes' with 'He'.",
                    },
                ],
                "flagged_sentences": [
                    {
                        "flagged_sentence": "He ate a apple.",
                        "corrected_sentence": "He ate an apple.",
                    },
                    {
                        "flagged_sentence": "She brought a umbrella.",
                        "corrected_sentence": "She brought an umbrella.",
                    },
                    {
                        "flagged_sentence": "He go early.",
                        "corrected_sentence": "He goes early.",
                    },
                ],
            }

            saved = database.save_user_grammar_results(
                user_a["id"], first_result, attempt_id=101, db_path=db_path
            )
            self.assertEqual(saved["saved_count"], 3)

            # Saving same attempt_id again must not duplicate notebook entries
            dup = database.save_user_grammar_results(
                user_a["id"], first_result, attempt_id=101, db_path=db_path
            )
            self.assertTrue(dup["skipped_duplicate"])

            # Second check with higher score shows improvement in weekly chart
            database.save_user_grammar_results(
                user_a["id"],
                {"score": 92.0, "word_count": 20, "mistakes": [], "flagged_sentences": []},
                attempt_id=102,
                db_path=db_path,
            )

            notebook_a = database.get_grammar_notebook(user_a["id"], db_path=db_path)
            notebook_b = database.get_grammar_notebook(user_b["id"], db_path=db_path)

            self.assertEqual(notebook_a["total_mistakes"], 3)
            self.assertEqual(notebook_a["top_category"], "article")
            self.assertIn("article mistakes most often", notebook_a["summary_insight"])
            self.assertEqual(notebook_a["categories"][0]["category"], "article")
            self.assertEqual(notebook_a["categories"][0]["total_count"], 2)
            self.assertGreaterEqual(len(notebook_a["categories"][0]["over_time"]), 7)
            self.assertEqual(len(notebook_a["weekly_improvement"]), 7)
            self.assertEqual(notebook_a["weekly_stats"]["latest_score"], 82.0)

            # User B sees none of User A's mistakes
            self.assertEqual(notebook_b["total_mistakes"], 0)
            self.assertEqual(notebook_b["categories"], [])

    def test_grammar_practice_completion_awards_xp_marks_mastered_and_allows_delete(self):
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "practice_xp.db"
            user = database.create_user("Learner", "learn@example.com", "hash", db_path=db_path)
            database.save_user_grammar_results(
                user["id"],
                {
                    "score": 80.0,
                    "word_count": 6,
                    "mistakes": [
                        {
                            "original": "a",
                            "suggested_correction": "an",
                            "sentence": "I want a orange.",
                            "category": "article",
                            "reason": "Use 'an' before 'orange'.",
                        }
                    ],
                    "flagged_sentences": [
                        {
                            "flagged_sentence": "I want a orange.",
                            "corrected_sentence": "I want an orange.",
                        }
                    ],
                },
                attempt_id=55,
                db_path=db_path,
            )
            notebook = database.get_grammar_notebook(user["id"], db_path=db_path)
            mistake_id = notebook["practice_queue"][0]["id"]

            with patch.object(database, "get_db_path", return_value=db_path):
                # Below 70% accuracy must reject
                with self.assertRaises(HTTPException) as low_acc:
                    main.complete_grammar_practice(
                        main.GrammarPracticeCompleteRequest(
                            mistake_id=mistake_id,
                            target_sentence="I want an orange.",
                            spoken_text="I want",
                            accuracy=50.0,
                        ),
                        current_user=user,
                    )
                self.assertEqual(low_acc.exception.status_code, 400)

                # Passing 100% match awards 25 + 10 XP and marks mistake mastered
                reward = main.complete_grammar_practice(
                    main.GrammarPracticeCompleteRequest(
                        mistake_id=mistake_id,
                        target_sentence="I want an orange.",
                        spoken_text="I want an orange",
                        accuracy=100.0,
                    ),
                    current_user=user,
                )
                self.assertEqual(reward["xp_earned"], 35)
                self.assertTrue(reward["mistake"]["mastered"])
                self.assertEqual(reward["mistake"]["practiced_count"], 1)

                # Verify deletion works for owner
                deleted = main.remove_grammar_mistake(mistake_id, current_user=user)
                self.assertEqual(deleted["status"], "deleted")
                after = main.read_grammar_notebook(current_user=user)
                self.assertEqual(after["total_mistakes"], 0)


if __name__ == "__main__":
    unittest.main()
