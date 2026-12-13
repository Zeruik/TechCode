import {registerRootComponent} from 'expo'
import * as Crypto from 'expo-crypto'
import nacl from 'tweetnacl'
import App from './App'

nacl.setPRNG((buffer,size)=>buffer.set(Crypto.getRandomBytes(size)))
registerRootComponent(App)
