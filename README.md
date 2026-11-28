# Trenes

quiero hacer un juego infantil con la siguiente jugabilidad:

un tablero con 2 estaciones de tren colocadas en esquinas opuestas del tablero.

por en medio del tablero se generarán piedras que serán obstáculos y por los cuales, las vías del tren no pueden cruzar.

en cada partida se generará un tablero con las estaciones colocadas y aleatoriamente saldrán unos cuantos obstáculos (más cuanto más alta sea la dificultad).

el jugador tiene a su disposición diferentes fichas de vías que se tienen que ir colocando en el tablero para construir al final una vía por la que el tren pueda pasar y llegar a la otra estación. 

las fichas de vías serán:

RECTA HACIA VERTICAL 

GIRO IZQUIERDA 

GIRO DERECHA

RECTA HORIZONTAL 

GIRO ARRIBA

GIRO ABAJO 



al colocar todas las fichas y pulsar al botón ARRANCA, se verá una animación del tren pasando por el camino generado.

en el menú principal hay un botón donde se podrá escoger el tamaño del tablero, y las opciones serán:

3x3

4x4

5x5

6x6

7x7

8x8

9x9

10x10



en todos los casos, el tablero se tiene que ajustar al tamaño de la pantalla para verlo siempre completo.

## Desarrollo

```sh
npm install
npm run dev
```

## APK Android

La app se empaqueta con [Capacitor](https://capacitorjs.com). Cada push a GitHub lanza el workflow
**Build APK** (`.github/workflows/android.yml`), que compila `rail-route-racer.apk` y lo deja
como artefacto del run y como release `latest-apk`.

Compilación local (requiere Android SDK y JDK 21):

```sh
npm run android:sync
cd android && ./gradlew assembleDebug
```
