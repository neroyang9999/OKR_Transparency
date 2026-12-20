import React,{useContext} from "react"
import {Local} from "./local"
export default function Copy({en,children}){return useContext(Local)?.english?en:children}
