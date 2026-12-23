'use strict';

const zmq = require('zeromq/v5-compat');

const args = process.argv.slice(2);
const [min, max] = args.map(Number);
if (args.length !== 2 || !args.every(value => /^-?\d+$/.test(value)) ||
    !Number.isSafeInteger(min) || !Number.isSafeInteger(max) ||
    min > max || !Number.isSafeInteger(max - min + 1)) {
  console.error('Укажите два целых числа min <= max: node game-client.js 1 100');
  console.error('Границы и размер диапазона должны быть безопасными целыми числами JavaScript.');
  process.exitCode = 1;
} else {
  play(min, max);
}

function play(min, max) {
  const secret = min + Math.floor(Math.random() * (max - min + 1));
  const socket = zmq.socket('req');
  socket.linger = 1000;
  let timer;
  let closed = false;
  let awaitingVictory = false;
  let attempts = 0;

  function close(code = 0) {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    socket.close();
    process.exitCode = code;
  }

  function fail(error) {
    console.error('Ошибка:', error.message);
    close(1);
  }

  function send(message) {
    console.log('Клиент →', JSON.stringify(message));
    socket.send(JSON.stringify(message));
    clearTimeout(timer);
    timer = setTimeout(() => fail(new Error('Нет ответа сервера в течение 10 секунд.')), 10000);
  }

  socket.on('error', fail);
  process.on('SIGINT', () => close(130));
  process.on('SIGTERM', () => close(143));

  socket.on('message', data => {
    clearTimeout(timer);
    console.log('Сервер →', data.toString());
    try {
      const message = JSON.parse(data.toString());
      if (!message || typeof message !== 'object') throw new Error('Некорректный ответ.');
      if (message.error) throw new Error(message.error);
      if (awaitingVictory) {
        if (message.status !== 'won') throw new Error('Ожидалось подтверждение победы.');
        console.log(`Число ${secret} угадано! Попыток: ${attempts}.`);
        close();
        return;
      }
      const answer = message.answer;
      if (!Number.isSafeInteger(answer) || answer < min || answer > max) {
        throw new Error('Сервер прислал число вне диапазона.');
      }
      attempts += 1;
      if (answer === secret) {
        awaitingVictory = true;
        send({ hint: 'correct' });
      } else {
        send({ hint: answer < secret ? 'more' : 'less' });
      }
    } catch (error) {
      fail(error);
    }
  });

  try {
    socket.connect('tcp://127.0.0.1:3000');
    console.log(`Загадано число ${secret} в диапазоне ${min}–${max}.`);
    send({ range: `${min}-${max}` });
  } catch (error) {
    fail(error);
  }
}