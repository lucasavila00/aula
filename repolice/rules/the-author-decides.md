# aula asks the author, and does not guess

The author of a video is an AI agent. It has the full context of the video, it has time, and it can ask a person. It can write a text or a scene again with no effort. aula has none of this context.

So when something that the author wrote can have two meanings, aula does not choose one. It gives an error, and the author makes the choice explicit.

These break the rule, when the place gives the fact:

- Code that chooses the meaning that is more frequent, more probable, or better by the words around it.
  - **The fact:** a full sentence, a scene or a setting that an author writes in a real video, what the author means with it, and the other thing that the video says or shows, with no error.
- Code that uses a list of names, a score or a pattern to find out which of two meanings the author has in mind.
  - **The fact:** a full sentence, a scene or a setting that an author writes in a real video, what the author means with it, and the other thing that the video says or shows, with no error.
- Code that corrects, completes or changes what the author wrote, and does not say it.
  - **The fact:** a full sentence, a scene or a setting that an author writes in a real video, the value in it that aula changes or ignores, and what the video has in its place, with no error.
- A `null` that aula accepts in a public file that an author writes, such as `aula.json`. It is a mistake of the author, and not another way to leave a setting out.
  - **The fact:** the file with the `null`, and what aula does with it, with no error.
- A choice between two meanings that the author sees only as a warning or a note, or does not see.
  - **The fact:** a full sentence, a scene or a setting that an author writes in a real video, what the author means with it, the other thing that the video says or shows, and the warning that the author sees.
- An error that does not say what is not clear, or does not give the forms that the author can write.
  - **The fact:** the input that an author writes, the full text of the error that the author sees, and what the author cannot know from it.

These do not break the rule:

- A list of words or names, a limit or a look at a neighbour word that changes the answer of a rule: the rule `a-rule-has-no-special-case` finds it, and needs no sentence that is read wrong. The next line is not for it.
- A list or a pattern that takes the meaning of the author in each sentence that you can think of. Code that guesses has a sentence where it is wrong: find it, or there is no place. One word alone, such as `m`, is no sentence. A sentence that nobody writes in a script, such as "He rose to the rank of Gen. Then he retired.", does not count.
- A form that has one meaning in each text, such as `5%`. Two forms that have the same meaning, such as `#FFF` and `#FFFFFF`, are no guess.
- A list that only shows that a form has one meaning. When a word is not in the list, the result is an error, and never another meaning.
- How a word sounds: the model of the voice, its note when it is not sure, and the table of words with their sounds. The author gives another sound with `pronounce`.
- A case for which the README of the package says why aula accepts it. A row of a table that only prints the case says no reason.
- **CAPTIONS ARE UNDER OUR CONTROL.** aula decides where a line breaks, the spacing and the timing.
- How a text looks, and not what it means.
- A default that the reference of the API describes, such as the pause between two sentences. An absent setting is not a mistake of the author.
- A behaviour that the reference of the API, Manim or a library of Manim defines, such as an index of a slice that is larger than the text, as in Python.
- A difference that no person can see or hear, such as a size that is rounded to a whole pixel.
- `null` in the data between two programs of aula. There, `null` and a missing key are the same.
- An input that no author gives: a value that other code of aula makes, a case that exists only in a comment or in a test, or a file that somebody must write byte by byte.
- A setting that a command does not use, because it has no effect on what this command makes.
- A value that another part of aula refuses before or after this code, with an error that is clear.
- An error that names the wrong value, when only the scene of the author has the right one, such as the name of a vertex of their graph.

**For the one who corrects it.** A report has none of this. Ask which one check would refuse this for each setting of this kind. For example, a grid refuses a letter that it does not know, and a table ignores the same letter: one check for the two is the correction, and not a second one in the table.

**Example.** "The U.S. Army" and "He lives in the U.S. Prices rose." have the same form, and only the second one has two sentences. aula refuses the two. The author writes "the US Army", or "in the US. Prices rose."

The rule is for all that an author gives to aula: the text of the narration, the scenes, the settings of a video and the commands. It is not for the text that a person writes in the web app of aula-cloud.
