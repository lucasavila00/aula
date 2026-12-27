//! A message on a stream.

use std::io::ErrorKind;
use std::num::NonZeroU32;

use aula_command::{Command, CommandName};
use aula_daemon_contract::{Answer, Request, Run, Stream, read, write};

fn run() -> Request {
    Request::Run(Box::new(Run {
        command: Command::new(CommandName::Draw),
        args: vec!["draw".to_owned(), "a.png".to_owned()],
        cwd: "/work".to_owned(),
        home: "/home/a".to_owned(),
        temp: "/tmp".to_owned(),
        terminal: true,
        variables: [("NAME".to_owned(), "é\n".to_owned())].into(),
        umask: 0o022,
        stdin: Some("export default 1;".to_owned()),
        sandbox: false,
        max_memory: Some(1 << 30),
        speech_requests_at_once: NonZeroU32::MIN,
        cloud: None,
    }))
}

#[test]
fn the_messages_come_in_their_order() {
    let mut stream = Vec::new();
    let output = Answer::Out { to: Stream::Stderr, text: "é".to_owned() };
    write(&mut stream, &run()).expect("a write");
    write(&mut stream, &output).expect("a write");
    let mut stream = &stream[..];
    assert_eq!(read(&mut stream).expect("a read"), Some(run()));
    assert_eq!(read(&mut stream).expect("a read"), Some(output));
    assert_eq!(read::<Answer>(&mut stream).expect("a read"), None);
}

#[test]
fn a_stream_with_no_whole_message_is_an_error() {
    let kind = |mut bytes: &[u8]| read::<Request>(&mut bytes).expect_err("no message").kind();
    let mut whole = Vec::new();
    write(&mut whole, &run()).expect("a write");
    assert_eq!(kind(&whole[..2]), ErrorKind::UnexpectedEof);
    assert_eq!(kind(&whole[..whole.len() - 1]), ErrorKind::UnexpectedEof);
    assert_eq!(kind(&[2, 0, 0, 0, b'{', b'}']), ErrorKind::InvalidData);
    assert_eq!(kind(&[255; 8]), ErrorKind::InvalidData);
}
