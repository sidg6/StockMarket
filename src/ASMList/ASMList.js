import React, { useEffect } from 'react';
import axios from 'axios';


const ASMList = () => {
    useEffect(async () => {
    //     let xhr = new XMLHttpRequest();
    //     xhr.open('GET', 'http://www.nseindia.com/api/reportASM');
    //     xhr.setRequestHeader('Content-Type','application/json');
        
    //     xhr.setRequestHeader('Access-Control-Allow-Origin','"nseindia.com')
    //     xhr.send();
    // xhr.onload = () => {
    //     console.log(xhr)
    // if (xhr.status == 200) {
    //     console.log(JSON.parse(xhr.response));
    // } else {
    //     console.log("error")
    // }
// }

fetch("https://www.nseindia.com/api/reportASM", {
  "headers": {
    "accept": "*/*",
    "accept-language": "en-US,en;q=0.9",
    "sec-ch-ua": "\" Not A;Brand\";v=\"99\", \"Chromium\";v=\"99\", \"Google Chrome\";v=\"99\"",
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": "\"Windows\"",
    "sec-fetch-dest": "empty",
    "sec-fetch-mode": "cors",
    "sec-fetch-site": "same-origin"
  },
  "referrer": "https://www.nseindia.com/reports/asm",
  "referrerPolicy": "strict-origin-when-cross-origin",
  "body": null,
  "method": "GET",
  "mode": "cors",
  "credentials": "include"
});
   
    },[])
    return (
        <div>
        
        </div>
    )
}

export default ASMList;
